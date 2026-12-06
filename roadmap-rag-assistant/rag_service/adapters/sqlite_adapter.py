"""SQLite Adapter — direct access to prisma/dev.db (or Turso).

Bypasses the Next.js API layer entirely. Useful for:
- CLI scripts and offline development
- Testing without starting the Next.js server
- Bulk import / migration pipelines

Schema matches the Prisma models: Roadmap and RoadmapItem (with roadmapId and section, ADR-0009).
All IDs use UUID v7 for time-ordered uniqueness.
"""

from __future__ import annotations

import logging
import re
import unicodedata

log = logging.getLogger(__name__)
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import aiosqlite
import uuid_utils

from rag_service.adapters.errors import DuplicateEntityError, find_duplicate, normalize_title
from rag_service.adapters.sections import resolve_section, sections_in_order
from rag_service.auth import is_owner, owner_only
from rag_service.write_grant import guard_writes


def _uuid7() -> str:
    return str(uuid_utils.uuid7())


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slugify(text: str) -> str:
    slug = text.lower().strip()
    slug = re.sub(r"[^\w\s-]", "", slug)
    slug = re.sub(r"[\s_-]+", "-", slug)
    slug = re.sub(r"^-+|-+$", "", slug)
    return slug or f"topic-{int(datetime.now(timezone.utc).timestamp())}"


def _lesson_slug(
    title: str,
    used: set[str],
    topic_slug: str | None = None,
    topic_used: set[str] | None = None,
) -> str:
    """Same rules as `allocateGlobalLessonSlug` in lib/utils.ts."""
    text = title.lower().strip().replace("đ", "d")
    text = "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))
    text = re.sub(r"[^\w\s-]", "", text, flags=re.ASCII)
    text = re.sub(r"[\s_-]+", "-", text, flags=re.ASCII)
    base = re.sub(r"^-+|-+$", "", text) or "lesson"
    if base not in used:
        return base
    taken_in_same_topic = base in topic_used if topic_used is not None else False
    if topic_slug and not taken_in_same_topic:
        clean_topic = _slugify(topic_slug)
        candidate = f"{base}-{clean_topic}"
        if candidate not in used:
            return candidate
    slug, n = f"{base}-2", 2
    while slug in used:
        n += 1
        slug = f"{base}-{n}"
    return slug


@guard_writes
class SqliteAdapter:
    """Adapter that reads/writes directly to the SQLite database file."""

    def __init__(self, db_path: str = "../prisma/dev.db") -> None:
        from pathlib import Path

        p = Path(db_path)
        if not p.exists() and "dev.db" in db_path:
            root_prisma = Path(__file__).resolve().parent.parent.parent.parent / "prisma" / "dev.db"
            cwd_prisma = Path("prisma/dev.db")
            if root_prisma.exists():
                self._db_path = str(root_prisma)
            elif cwd_prisma.exists():
                self._db_path = str(cwd_prisma)
            else:
                self._db_path = db_path
        else:
            self._db_path = db_path

    @asynccontextmanager
    async def _connect(self):
        async with aiosqlite.connect(self._db_path) as db:
            db.row_factory = aiosqlite.Row
            await db.execute("PRAGMA journal_mode=WAL")
            await db.execute("PRAGMA foreign_keys=ON")
            yield db

    async def _find_topic(self, db, identifier: str):
        """The topic by slug, then by title (case-insensitive), or None."""
        cursor = await db.execute(
            "SELECT * FROM Roadmap WHERE slug = ? OR lower(slug) = lower(?) OR lower(title) = lower(?)",
            (identifier, identifier, identifier),
        )
        return await cursor.fetchone()

    async def _items_of(self, db, roadmap_id: str) -> list[dict]:
        cursor = await db.execute(
            'SELECT * FROM RoadmapItem WHERE roadmapId = ? ORDER BY "order" ASC', (roadmap_id,)
        )
        return [dict(r) for r in await cursor.fetchall()]

    # ── Topics ────────────────────────────────────────────────────────────

    async def list_topics(self) -> list[dict]:
        async with self._connect() as db:
            cursor = await db.execute(
                """
                SELECT r.id, r.slug, r.title, r.description, r.icon, r."order", r.isLocked,
                       COUNT(i.id) AS item_count
                FROM Roadmap r
                LEFT JOIN RoadmapItem i ON i.roadmapId = r.id
                GROUP BY r.id
                ORDER BY r."order" ASC
                """
            )
            rows = await cursor.fetchall()
            return [
                {
                    "id": row["id"],
                    "slug": row["slug"],
                    "title": row["title"],
                    "description": row["description"],
                    "icon": row["icon"],
                    "order": row["order"],
                    "isLocked": bool(row["isLocked"]),
                    "_count": {"items": row["item_count"]},
                }
                for row in rows
            ]

    async def index_version(self) -> str:
        """Same fingerprint as GET /api/v1/roadmaps/index-version: counts and latest updatedAt of topics and lessons."""
        async with self._connect() as db:
            parts = []
            for table in ("Roadmap", "RoadmapItem"):
                cursor = await db.execute(f"SELECT COUNT(*), MAX(updatedAt) FROM {table}")  # noqa: S608 -- fixed internal table tuple
                count, latest = await cursor.fetchone()
                parts += [str(count), str(latest or 0)]
            return ".".join(parts)

    async def export_full_hierarchy(self) -> list[dict]:
        """Every topic with its lessons, in page order.

        Lessons carry no `chunks` (Next.js computes heading anchors), so the index keeps them whole here.
        """
        results = []
        for topic in await self.list_topics():
            full = await self.get_topic(topic["slug"])
            if full:
                results.append(full)
        return results

    async def get_topic(self, slug: str) -> dict | None:
        async with self._connect() as db:
            row = await self._find_topic(db, slug)
            if not row:
                return None
            topic = dict(row)
            items = await self._items_of(db, topic["id"])
            if not is_owner():
                items = [{k: v for k, v in item.items() if k not in ("status", "statusUpdatedAt")} for item in items]
            topic["items"] = items
            topic["sections"] = sections_in_order(items)
            return topic

    @owner_only
    async def create_topic(self, title: str, description: str = "") -> dict:
        topic_id = _uuid7()
        slug = _slugify(title)
        now = _now_iso()

        async with self._connect() as db:
            cursor = await db.execute("SELECT id, slug, title FROM Roadmap")
            topics = [dict(r) for r in await cursor.fetchall()]
            dup = find_duplicate(topics, title) or next((t for t in topics if t["slug"] == slug), None)
            if dup:
                raise DuplicateEntityError("topic", dup["title"], dup)

            order = len(topics) + 1
            await db.execute(
                """
                INSERT INTO Roadmap (id, slug, title, description, icon, "order", isLocked, createdAt, updatedAt)
                VALUES (?, ?, ?, ?, 'Layers', ?, 0, ?, ?)
                """,
                (topic_id, slug, title.strip(), description.strip() or None, order, now, now),
            )
            await db.commit()

        return {"id": topic_id, "slug": slug, "title": title.strip(), "description": description.strip()}

    @owner_only
    async def update_topic(self, slug: str, **kwargs: object) -> dict:
        async with self._connect() as db:
            row = await self._find_topic(db, slug)
            if not row:
                raise ValueError(f"Topic '{slug}' not found")
            sets = ["updatedAt = ?"]
            args: list[str | int | None] = [_now_iso()]
            if kwargs.get("title") is not None:
                sets.append("title = ?")
                args.append(str(kwargs["title"]).strip())
            if kwargs.get("description") is not None:
                sets.append("description = ?")
                args.append(str(kwargs["description"]).strip() or None)
            if kwargs.get("isLocked") is not None:
                sets.append("isLocked = ?")
                args.append(1 if kwargs["isLocked"] else 0)
            await db.execute(f"UPDATE Roadmap SET {', '.join(sets)} WHERE id = ?", (*args, row["id"]))  # noqa: S608 -- fixed column names; values parameterized
            await db.commit()
            cursor = await db.execute("SELECT * FROM Roadmap WHERE id = ?", (row["id"],))
            return dict(await cursor.fetchone())

    @owner_only
    async def delete_topic(self, slug: str) -> bool:
        async with self._connect() as db:
            row = await self._find_topic(db, slug)
            if not row:
                return False
            topic_slug = dict(row).get("slug") or slug.strip().lower()
            await db.execute("DELETE FROM Roadmap WHERE id = ?", (row["id"],))
            cursor = await db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='OwnerMemory'"
            )
            if await cursor.fetchone():
                await db.execute("DELETE FROM OwnerMemory WHERE scopeTopicSlug = ?", (topic_slug,))
            await db.commit()
            from rag_service.core.memory import owner_memory_store

            owner_memory_store.invalidate()
            return True

    # ── Lessons ──────────────────────────────────────────────────────────

    @owner_only
    async def create_item(
        self,
        topic_slug: str,
        section: str | None,
        title: str,
        description: str = "",
        content: str = "",
        status: str | None = None,
    ) -> dict:
        clean_status = "known"
        if status is not None:
            clean_status = status.strip().lower()
            if clean_status not in ("known", "learning", "target"):
                raise ValueError(f"Invalid lesson status '{status}'")

        async with self._connect() as db:
            topic = await self._find_topic(db, topic_slug)
            if not topic:
                raise ValueError(f"Topic '{topic_slug}' not found")
            items = await self._items_of(db, topic["id"])
            dup = find_duplicate(items, title)
            if dup:
                raise DuplicateEntityError("item", dup["title"], {**dup, "roadmapSlug": topic["slug"]})

            used = resolve_section([i.get("section") for i in items], section)
            order = max((i["order"] for i in items), default=0) + 1
            global_cursor = await db.execute("SELECT slug FROM RoadmapItem WHERE slug IS NOT NULL AND slug != ''")
            global_slugs = {row[0] for row in await global_cursor.fetchall() if row[0]}
            try:
                redirect_cursor = await db.execute("SELECT fromSlug FROM SlugRedirect WHERE entity = 'lesson'")
                global_slugs.update(row[0] for row in await redirect_cursor.fetchall() if row[0])
            except Exception as exc:
                log.debug("SlugRedirect lookup skipped: %s", exc)
            topic_used = {i["slug"] for i in items if i.get("slug")}
            slug = _lesson_slug(title, global_slugs, topic["slug"], topic_used)
            item_id, now = _uuid7(), _now_iso()
            col_cur = await db.execute("PRAGMA table_info(RoadmapItem)")
            columns = {row[1] for row in await col_cur.fetchall()}
            if "status" in columns:
                await db.execute(
                    """
                    INSERT INTO RoadmapItem (id, roadmapId, slug, section, title, description, content, "order", status, createdAt, updatedAt)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        item_id,
                        topic["id"],
                        slug,
                        used,
                        title.strip(),
                        description.strip(),
                        content or None,
                        order,
                        clean_status,
                        now,
                        now,
                    ),
                )
            else:
                await db.execute(
                    """
                    INSERT INTO RoadmapItem (id, roadmapId, slug, section, title, description, content, "order", createdAt, updatedAt)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        item_id,
                        topic["id"],
                        slug,
                        used,
                        title.strip(),
                        description.strip(),
                        content or None,
                        order,
                        now,
                        now,
                    ),
                )
            await db.commit()
        return {
            "id": item_id,
            "slug": slug,
            "roadmapSlug": topic["slug"],
            "section": used,
            "title": title.strip(),
            "description": description.strip(),
            "status": clean_status,
            "order": order,
        }

    @owner_only
    async def create_relation(self, lesson_id: str, target_lesson_id: str) -> dict:
        a, b = lesson_id.strip(), target_lesson_id.strip()
        if not a or not b or a == b:
            raise ValueError("Cannot relate a lesson to itself")
        from_id, to_id = (a, b) if a < b else (b, a)
        async with self._connect() as db:
            await db.execute(
                """
                INSERT OR IGNORE INTO KnowledgeRelation (id, fromLessonId, toLessonId, relationType, createdAt)
                VALUES (?, ?, ?, 'relates', ?)
                """,
                (_uuid7(), from_id, to_id, _now_iso()),
            )
            await db.commit()
        return {"created": True}

    async def _append_status_updates(
        self,
        current_dict: dict[str, object],
        kwargs: dict[str, object],
        sets: list[str],
        args: list[str | int | float | None],
    ) -> None:
        from rag_service.domains.roadmap.lesson_status import compute_fsrs_next_review

        status_changed = False
        next_status = ""
        if kwargs.get("status") is not None:
            status = str(kwargs["status"]).strip().lower()
            if status not in ("known", "learning", "target"):
                raise ValueError(f"Invalid lesson status '{status}'")
            current_status = current_dict.get("status") or "known"
            if status != current_status:
                status_changed = True
                next_status = status
                sets.extend(["status = ?", "statusUpdatedAt = ?"])
                args.extend([status, _now_iso()])
        if not status_changed and kwargs.get("markReviewed") is True:
            sets.append("statusUpdatedAt = ?")
            args.append(_now_iso())

        if any(k in kwargs for k in ("reviewIntervalDays", "nextReviewAt", "easeScore")):
            for col in ("reviewIntervalDays", "nextReviewAt", "easeScore"):
                if col in kwargs:
                    sets.append(f"{col} = ?")
                    args.append(kwargs[col])  # type: ignore[arg-type]
            return

        if status_changed and next_status != "known":
            sets.extend(["reviewIntervalDays = ?", "nextReviewAt = ?"])
            args.extend([None, None])
            return

        if kwargs.get("markReviewed") is True or (status_changed and next_status == "known"):
            outcome_raw = str(kwargs.get("reviewOutcome") or "good")
            pass_ratio = 0.7 if outcome_raw == "hard" else (0.0 if outcome_raw == "lapse" else 1.0)
            prev_ivl = None if status_changed else current_dict.get("reviewIntervalDays")
            raw_ease = current_dict.get("easeScore")
            fsrs = compute_fsrs_next_review(
                float(prev_ivl) if isinstance(prev_ivl, (int, float)) else None,
                float(raw_ease) if isinstance(raw_ease, (int, float)) else None,
                pass_ratio,
            )
            sets.extend(["reviewIntervalDays = ?", "easeScore = ?", "nextReviewAt = ?"])
            args.extend([fsrs["reviewIntervalDays"], fsrs["easeScore"], fsrs["nextReviewAt"]])

    async def _build_item_update_clause(
        self, db, item_id: str, current: dict[str, object], kwargs: dict[str, object]
    ) -> tuple[list[str], list[str | int | float | None]]:
        sets = ["updatedAt = ?"]
        args: list[str | int | float | None] = [_now_iso()]
        if kwargs.get("title") is not None:
            title = str(kwargs["title"]).strip()
            siblings = await self._items_of(db, str(current["roadmapId"]))
            dup = find_duplicate([s for s in siblings if s["id"] != item_id], title)
            if dup:
                raise DuplicateEntityError("item", dup["title"], dup)
            sets.append("title = ?")
            args.append(title)
        if kwargs.get("description") is not None:
            sets.append("description = ?")
            args.append(str(kwargs["description"]).strip())
        if "section" in kwargs:
            siblings = await self._items_of(db, str(current["roadmapId"]))
            others = [s.get("section") for s in siblings if s["id"] != item_id]
            sets.append("section = ?")
            args.append(resolve_section(others, kwargs["section"]))  # type: ignore[arg-type]
        await self._append_status_updates(current, kwargs, sets, args)
        return sets, args

    @owner_only
    async def update_item(self, item_id: str, **kwargs: object) -> dict:
        async with self._connect() as db:
            cursor = await db.execute("SELECT * FROM RoadmapItem WHERE id = ?", (item_id,))
            current_row = await cursor.fetchone()
            if not current_row:
                raise ValueError(f"Lesson '{item_id}' not found")
            sets, args = await self._build_item_update_clause(db, item_id, dict(current_row), kwargs)
            await db.execute(f"UPDATE RoadmapItem SET {', '.join(sets)} WHERE id = ?", (*args, item_id))  # noqa: S608 -- fixed column names; values parameterized
            await db.commit()
            cursor = await db.execute("SELECT * FROM RoadmapItem WHERE id = ?", (item_id,))
            return dict(await cursor.fetchone())

    @owner_only
    async def update_item_content(self, item_id: str, content: str) -> dict:
        async with self._connect() as db:
            cursor = await db.execute(
                "UPDATE RoadmapItem SET content = ?, updatedAt = ? WHERE id = ?", (content, _now_iso(), item_id)
            )
            if cursor.rowcount == 0:
                raise ValueError(f"Lesson '{item_id}' not found")
            await db.commit()
            cursor = await db.execute("SELECT * FROM RoadmapItem WHERE id = ?", (item_id,))
            return dict(await cursor.fetchone())

    @owner_only
    async def delete_item(self, item_id: str) -> bool:
        async with self._connect() as db:
            cursor = await db.execute("DELETE FROM RoadmapItem WHERE id = ?", (item_id,))
            await db.commit()
            return cursor.rowcount > 0

    @owner_only
    async def update_section(self, topic_slug: str, from_name: str, to_name: str) -> dict:
        async with self._connect() as db:
            topic = await self._find_topic(db, topic_slug)
            if not topic:
                raise ValueError(f"Topic '{topic_slug}' not found")
            items = await self._items_of(db, topic["id"])
            wanted = normalize_title(from_name)
            moving = [i for i in items if i.get("section") and normalize_title(i["section"]) == wanted]
            if not moving:
                raise ValueError(f"No section '{from_name}' in '{topic_slug}'")
            target = resolve_section([i.get("section") for i in items], to_name)
            for item in moving:
                await db.execute("UPDATE RoadmapItem SET section = ?, updatedAt = ? WHERE id = ?", (target, _now_iso(), item["id"]))
            await db.commit()
        return {"renamed": len(moving), "section": target}

    @owner_only
    async def update_item_order(self, topic_slug: str, ordered_ids: list[str]) -> bool:
        async with self._connect() as db:
            topic = await self._find_topic(db, topic_slug)
            if not topic:
                raise ValueError(f"Topic '{topic_slug}' not found")
            for index, item_id in enumerate(ordered_ids, start=1):
                await db.execute(
                    "UPDATE RoadmapItem SET \"order\" = ? WHERE id = ? AND roadmapId = ?",
                    (index, item_id, topic["id"]),
                )
            await db.commit()
        return True
