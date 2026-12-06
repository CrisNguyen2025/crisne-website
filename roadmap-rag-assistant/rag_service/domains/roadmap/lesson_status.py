"""Lesson Status management (ADR-0010): read progress & change status with preview (owner only).

Provides pure sorting/filtering functions for:
- (a) What do I know about X ("tôi đang biết gì về X")
- (b) What to learn next ("nên học gì tiếp": learning first, then target)
- (c) Lessons needing review ("bài nào cần ôn lại": known sorted by statusUpdatedAt ascending, nulls first)
- (d) Lesson status change command with confirmation preview ("đánh dấu bài X là đang học")
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
import logging
import re
from dataclasses import dataclass
from typing import Any, AsyncGenerator, Optional, Sequence

log = logging.getLogger(__name__)

from rag_service.auth import OWNER_ONLY_MESSAGE, is_owner
from rag_service.domains.roadmap.host import AgentHostMixin
from rag_service.domains.roadmap.lesson_content import matches_page_item
from rag_service.domains.roadmap.retrieval.relevance import fold
from rag_service.domains.roadmap.router.policy import KNOWN_CUE, REVIEW_CUE, asks_next_lesson
from rag_service.domains.roadmap.router.vietnamese import normalize_vietnamese
from rag_service.state.session_store import build_action_preview_event
from rag_service.tools import get_adapter
from rag_service.tools.topic_resolver import resolve_topic, topic_named_in_message

LESSON_STATUSES = ("known", "learning", "target")

LESSON_STATUS_LABEL = {
    "known": "Đã nắm",
    "learning": "Đang học",
    "target": "Mục tiêu",
}

# ── Pure Sorting and Filtering Functions (Step 1) ──────────────────────────


def _status_of(item: dict) -> str:
    status = item.get("status")
    return str(status).strip().lower() if status else "known"


def compute_fsrs_next_review(
    interval_days: float | None,
    ease_score: float | None,
    pass_ratio: float = 1.0,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Pure FSRS-lite interval progression (ADR-0025) for Owner-only Active Recall scheduling."""
    base_now = now or datetime.now(UTC)
    ease = max(1.3, min(3.5, float(ease_score) if ease_score is not None else 2.5))
    prev = float(interval_days) if interval_days is not None and float(interval_days) > 0 else 0.0

    if pass_ratio < 0.66:
        next_ease = max(1.3, round(ease - 0.2, 2))
        next_interval = 1.0
    elif pass_ratio < 0.99:
        next_ease = max(1.3, round(ease - 0.05, 2))
        next_interval = 1.5 if prev <= 0 else min(180.0, round(max(1.0, prev * 1.25), 1))
    else:
        next_ease = min(3.5, round(ease + 0.1, 2))
        next_interval = 3.0 if prev <= 0 else min(180.0, round(prev * next_ease, 1))

    next_at = (base_now + timedelta(days=next_interval)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "reviewIntervalDays": next_interval,
        "easeScore": next_ease,
        "nextReviewAt": next_at,
    }


def split_due_and_upcoming_reviews(
    items: Sequence[dict],
    now_iso: str | None = None,
) -> tuple[list[dict], list[dict]]:
    """Split 'known' lessons into due now (overdue or never scheduled) vs future scheduled."""
    ref_iso = now_iso or datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    ordered = filter_and_sort_review_lessons(items, now_iso=ref_iso)
    due: list[dict] = []
    upcoming: list[dict] = []
    for item in ordered:
        next_rev = str(item.get("nextReviewAt") or "").strip()
        if next_rev and next_rev > ref_iso:
            upcoming.append(item)
        else:
            due.append(item)
    return due, upcoming


def filter_and_sort_review_lessons(
    items: Sequence[dict],
    now_iso: str | None = None,
) -> list[dict]:
    """Filter 'known' lessons and prioritize FSRS overdue -> unscheduled -> oldest statusUpdatedAt -> future."""
    ref_iso = now_iso or datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    known = [i for i in items if _status_of(i) == "known"]

    def _sort_key(item: dict) -> tuple[int, str]:
        next_rev = str(item.get("nextReviewAt") or "").strip()
        if next_rev:
            if next_rev <= ref_iso:
                return (0, next_rev)
            return (3, next_rev)
        ts = str(item.get("statusUpdatedAt") or "").strip()
        if not ts:
            return (1, "")
        return (2, ts)

    return sorted(known, key=_sort_key)


def filter_and_sort_next_lessons(
    items: Sequence[dict],
    prerequisite_ids: Sequence[str] = (),
) -> tuple[list[dict], list[dict]]:
    """Separate lessons into learning (first) and target (second, unmet prerequisites first)."""
    prereq_set = {str(pid).strip() for pid in prerequisite_ids if str(pid).strip()}
    learning = [i for i in items if _status_of(i) == "learning"]
    target = [i for i in items if _status_of(i) == "target"]
    if prereq_set:
        target = sorted(
            target,
            key=lambda it: (0 if str(it.get("id") or "") in prereq_set else 1),
        )
    return learning, target


def format_digest_reply(
    items: Sequence[dict],
    topic_title: Optional[str] = None,
    now_iso: Optional[str] = None,
) -> str:
    """Format daily/weekly learning digest (/digest, ADR-0025)."""
    known = filter_known_lessons(items)
    learning, target = filter_and_sort_next_lessons(items)
    due, upcoming = split_due_and_upcoming_reviews(items, now_iso=now_iso)

    scope = f"Topic **{topic_title}**" if topic_title else "**toàn bộ lộ trình**"
    lines = [
        f"🗓️ **Bản tin ôn tập & tiến độ (`/digest`) — {scope}**\n",
        f"- ✅ Đã nắm: **{len(known)}** · 📖 Đang học: **{len(learning)}** · 🎯 Mục tiêu: **{len(target)}**",
    ]
    if due:
        lines.append(f"\n🔔 **Đến hạn ôn hôm nay ({len(due)} bài):**")
        for idx, item in enumerate(due[:3], start=1):
            ivl = item.get("reviewIntervalDays")
            ivl_note = f" *(chu kỳ {ivl:g} ngày)*" if isinstance(ivl, (int, float)) else ""
            topic_note = f" — *{item.get('topic_title')}*" if not topic_title and item.get("topic_title") else ""
            lines.append(f"{idx}. **{item.get('title') or item.get('id')}**{topic_note}{ivl_note}")
    elif upcoming:
        nxt = upcoming[0]
        nxt_date = str(nxt.get("nextReviewAt") or "")[:10]
        lines.append(
            f"\n✨ Không có bài quá hạn hôm nay. Lượt ôn gần nhất: **{nxt.get('title')}** ({nxt_date})."
        )

    if learning:
        lines.append(f"\n📖 **Đang học dở ({len(learning)} bài):**")
        for idx, item in enumerate(learning[:3], start=1):
            topic_note = f" — *{item.get('topic_title')}*" if not topic_title and item.get("topic_title") else ""
            lines.append(f"{idx}. **{item.get('title') or item.get('id')}**{topic_note}")

    if target:
        lines.append("\n🎯 **Mục tiêu kế tiếp:**")
        for idx, item in enumerate(target[:2], start=1):
            topic_note = f" — *{item.get('topic_title')}*" if not topic_title and item.get("topic_title") else ""
            lines.append(f"{idx}. **{item.get('title') or item.get('id')}**{topic_note}")

    lines.append("\n💡 Gõ `quiz bài cần ôn nhất` để ôn ngay 3 câu, hoặc `/radar` để rà khoảng trống kỹ năng.")
    return "\n".join(lines)


def filter_known_lessons(items: Sequence[dict]) -> list[dict]:
    """Filter lessons currently in 'known' status."""
    return [i for i in items if _status_of(i) == "known"]


def format_review_reply(items: Sequence[dict], topic_title: Optional[str] = None) -> str:
    """Format reply for query (c): lessons needing review."""
    header = "📚 **Các bài cần ôn lại**"
    if topic_title:
        header += f" trong topic **{topic_title}**"
    header += " (ưu tiên bài lâu chưa ôn hoặc chưa có thời gian cập nhật):\n\n"

    if not items:
        where = f" trong topic '{topic_title}'" if topic_title else ""
        return f"Hiện chưa có bài nào ở trạng thái **Đã nắm** cần ôn lại{where}."

    lines = [header]
    for idx, item in enumerate(items, start=1):
        title = item.get("title") or item.get("id")
        topic_info = ""
        if not topic_title and (item.get("topic_title") or item.get("topic_slug")):
            topic_info = f" *(topic: {item.get('topic_title') or item.get('topic_slug')}*)"
        lines.append(f"{idx}. **{title}**{topic_info}")
    lines.append("\n💡 Nhắn `quiz <tên bài>` hoặc `quiz bài cần ôn nhất` để ôn nhanh 3 câu.")
    return "\n".join(lines)


def format_next_learning_reply(
    learning: Sequence[dict], target: Sequence[dict], topic_title: Optional[str] = None
) -> str:
    """Format reply for query (b): what to learn next."""
    if not learning and not target:
        where = f" trong topic '{topic_title}'" if topic_title else ""
        return f"Hiện chưa có bài nào ở trạng thái **Đang học** hoặc **Mục tiêu**{where}."

    header = "🎯 **Gợi ý bài nên học tiếp**"
    if topic_title:
        header += f" trong topic **{topic_title}**"
    header += ":\n"
    parts = [header]

    if learning:
        parts.append("\n**Đang học (ưu tiên hoàn thành):**")
        for idx, item in enumerate(learning, start=1):
            title = item.get("title") or item.get("id")
            topic_info = ""
            if not topic_title and (item.get("topic_title") or item.get("topic_slug")):
                topic_info = f" *(topic: {item.get('topic_title') or item.get('topic_slug')}*)"
            parts.append(f"{idx}. **{title}**{topic_info}")

    if target:
        parts.append("\n**Mục tiêu tiếp theo:**")
        for idx, item in enumerate(target, start=1):
            title = item.get("title") or item.get("id")
            topic_info = ""
            if not topic_title and (item.get("topic_title") or item.get("topic_slug")):
                topic_info = f" *(topic: {item.get('topic_title') or item.get('topic_slug')}*)"
            parts.append(f"{idx}. **{title}**{topic_info}")

    return "\n".join(parts)


def format_what_i_know_reply(
    known: Sequence[dict],
    topic_title: str,
    learning: Sequence[dict] = (),
    target: Sequence[dict] = (),
) -> str:
    """Format reply for query (a): what do I know about topic X."""
    header = f"🧠 **Tiến độ học tập về topic {topic_title}:**\n"
    parts = [header]

    if known:
        parts.append(f"\n**Đã nắm ({len(known)} bài):**")
        for idx, item in enumerate(known, start=1):
            parts.append(f"{idx}. **{item.get('title') or item.get('id')}**")
    else:
        parts.append("\n**Đã nắm:** Chưa có bài nào.")

    if learning:
        parts.append(f"\n**Đang học ({len(learning)} bài):**")
        for idx, item in enumerate(learning, start=1):
            parts.append(f"{idx}. **{item.get('title') or item.get('id')}**")

    if target:
        parts.append(f"\n**Mục tiêu ({len(target)} bài):**")
        for idx, item in enumerate(target, start=1):
            parts.append(f"{idx}. **{item.get('title') or item.get('id')}**")

    return "\n".join(parts)


# ── Query Recognition & Parsing ────────────────────────────────────────────

def asks_review(text: str) -> bool:
    """True when the user asks which lessons to review (query c)."""
    flat = fold(normalize_vietnamese(text).lower())
    # Must not be a change request or tech question
    if re.search(r"\b(?:danh\s+dau|chuyen|dat|mark|set|doi|giai\s+thich|la\s+gi)\b", flat):
        return False
    return REVIEW_CUE.search(flat) is not None


def asks_next_learning(text: str) -> bool:
    """True when the user asks what to learn next (query b)."""
    flat = fold(normalize_vietnamese(text).lower())
    if re.search(r"\b(?:danh\s+dau|chuyen|dat|mark|set|doi|giai\s+thich|la\s+gi)\b", flat):
        return False
    return asks_next_lesson(flat)


def asks_what_i_know(text: str) -> bool:
    """True when the user asks what they know / have learned about X (query a)."""
    flat = fold(normalize_vietnamese(text).lower())
    if re.search(r"\b(?:danh\s+dau|chuyen|dat|mark|set|doi)\b", flat):
        return False
    return KNOWN_CUE.search(flat) is not None


# ── Status Change Command Parsing (Query d) ────────────────────────────────

_CHANGE_VERBS = r"(?:danh\s+dau|chuyen|dat|mark|set\s+status|set|doi\s+trang\s+thai|doi|thay\s+doi\s+trang\s+thai|thay\s+doi|cap\s+nhat\s+trang\s+thai)"

_STATUS_MAP = {
    "known": ["known", "da nam", "nam", "done", "hoan thanh"],
    "learning": ["learning", "dang hoc", "in progress", "dang lam"],
    "target": ["target", "muc tieu", "se hoc", "du dinh"],
}

_POINTING_WORDS = {"", "nay", "do", "day", "kia", "hien tai", "vua tao", "vua them", "no", "this", "it"}


@dataclass(frozen=True)
class StatusChangeRequest:
    lesson: str  # Lesson name or empty string if referring to current page lesson
    new_status: str  # "known" | "learning" | "target"
    topic_hint: Optional[str] = None


def _resolve_status_string(raw: str) -> Optional[str]:
    flat = fold(raw.lower()).strip()
    for status, phrases in _STATUS_MAP.items():
        for p in phrases:
            if flat == p or re.search(rf"\b{re.escape(p)}\b", flat):
                return status
    return None


_VERB = r"(?:đánh\s+dấu|danh\s+dau|chuyển|chuyen|đặt|dat|mark|set\s+status|set|đổi\s+trạng\s+thái|doi\s+trang\s+thai|đổi|doi|thay\s+đổi\s+trạng\s+thái|thay\s+doi\s+trang\s+thai|thay\s+đổi|thay\s+doi|cập\s+nhật\s+trạng\s+thái|cap\s+nhat\s+trang\s+thai)"
_CONN = r"(?:sang|thành|thanh|là|la|as|to|vào|vao)?\s*(?:trạng\s+thái\s+|trang\s+thai\s+)?"
_STAT = r"(?:đã\s+nắm|da\s+nam|known|done|hoàn\s+thành|hoan\s+thanh|đang\s+học|dang\s+hoc|learning|in\s+progress|mục\s+tiêu|muc\s+tieu|target|sẽ\s+học|se\s+hoc)"

_STATUS_CHANGE_RE = re.compile(
    rf"^\s*(?:hãy\s+|hay\s+|vui\s+lòng\s+|vui\s+long\s+)?{_VERB}\s+(?:trạng\s+thái\s+)?(?:bài\s+học\s+|bài\s+|bai\s+|lesson\s+|item\s+)?(?P<lesson>.+?)\s+{_CONN}(?P<status>{_STAT})\s*[.!?\s]*$",
    re.IGNORECASE,
)


def parse_status_change_request(text: str) -> Optional[StatusChangeRequest]:
    """Parse an explicit status-change command.

    Must contain an explicit change verb + lesson name + target status.
    Will NOT match explanatory questions like 'tôi đang học RAG, giải thích chunking'.
    """
    flat = fold(normalize_vietnamese(text).lower()).strip()

    # If it's a question seeking explanations, it's not a status change command
    if re.search(r"\b(?:giai\s+thich|la\s+gi|the\s+nao|huong\s+dan|tai\s+sao|so\s+sanh)\b", flat):
        return None

    m = _STATUS_CHANGE_RE.match(text.strip())
    if not m:
        return None

    raw_lesson = m.group("lesson").strip(" '\"`.:,")
    raw_status = m.group("status")
    resolved_status = _resolve_status_string(raw_status)
    if not resolved_status:
        return None

    if fold(raw_lesson.lower()) in _POINTING_WORDS:
        raw_lesson = ""

    return StatusChangeRequest(lesson=raw_lesson, new_status=resolved_status, topic_hint=None)


# ── LessonStatusCommands Mixin ─────────────────────────────────────────────


async def _all_owner_items(adapter: Any) -> list[dict]:
    """Every lesson across all topics with its Owner status preserved (never /full-export, ADR-0010)."""
    topics = [t for t in (await adapter.list_topics() or []) if t.get("slug")]
    details = await asyncio.gather(*(adapter.get_topic(t["slug"]) for t in topics))
    all_items: list[dict] = []
    for t, detail in zip(topics, details, strict=True):
        if not detail:
            continue
        for it in detail.get("items") or []:
            all_items.append({
                **it,
                "topic_title": detail.get("title") or t.get("title"),
                "topic_slug": detail.get("slug") or t.get("slug"),
            })
    return all_items


class LessonStatusCommands(AgentHostMixin):
    async def _resolve_target_topic(
        self, topic_hint: Optional[str], content: str, page_context, session_ctx
    ) -> Optional[dict]:
        """Find the topic for status queries/commands."""
        adapter = get_adapter()
        candidates: list[Optional[str]] = [topic_hint] if topic_hint else []
        candidates += [
            await topic_named_in_message(content),
            (page_context or {}).get("roadmapSlug"),
            session_ctx.active_topic_slug,
        ]
        for ref in candidates:
            if not ref:
                continue
            found = await resolve_topic(ref)
            if found.status == "found" and found.slug:
                return await adapter.get_topic(found.slug)
            try:
                top = await adapter.get_topic(ref)
                if top:
                    return top
            except Exception as exc:
                log.debug("Topic fallback lookup failed for %r: %s", ref, exc)
        return None

    def _find_lesson_for_status(
        self, items: list[dict], req, page_context, session_ctx
    ) -> Optional[dict]:
        if req.lesson:
            wanted = fold(req.lesson).lower()
            for item in items:
                title_flat = fold(item.get("title", "")).lower()
                if title_flat == wanted or wanted in title_flat:
                    return item
            return None
        current_item_id = ((page_context or {}).get("itemId") or "").strip() or (
            session_ctx.active_lesson_id or ""
        ).strip()
        if not current_item_id:
            return None
        return next((i for i in items if matches_page_item(i, current_item_id)), None)

    async def _resolve_status_change_target(
        self, req, content: str, page_context, session_ctx
    ) -> tuple[Optional[dict], Optional[dict], Optional[str]]:
        topic = await self._resolve_target_topic(req.topic_hint, content, page_context, session_ctx)
        if not topic:
            return (
                None,
                None,
                "Chưa xác định được topic để đổi trạng thái bài. Hãy mở topic trên trang hoặc nêu tên topic trong câu lệnh.",
            )
        lesson = self._find_lesson_for_status(topic.get("items") or [], req, page_context, session_ctx)
        if not lesson:
            msg = (
                f"Không tìm thấy bài '{req.lesson}' trong topic '{topic.get('title')}'"
                if req.lesson
                else "Chưa xác định được bài học cần đổi trạng thái"
            )
            return topic, None, msg + ". Vui lòng kiểm tra lại tên bài."
        current_status = _status_of(lesson)
        if current_status == req.new_status:
            curr_label = LESSON_STATUS_LABEL.get(current_status, current_status)
            return topic, lesson, f"Bài **{lesson.get('title')}** đã ở trạng thái **{curr_label}** rồi, không cần đổi."
        return topic, lesson, None

    async def handle_status_change(
        self,
        *,
        content: str,
        page_context,
        session_ctx,
        delay: float,
        outcome: dict,
    ) -> AsyncGenerator[dict, None]:
        """Handle (d), a previewed lesson status change. Runs before the router: it writes, after "ok".

        Sets outcome["handled"] = True when handled.
        """
        req = parse_status_change_request(content)
        if req is None:
            return
        outcome["handled"] = True
        if not is_owner():
            async for ev in self._stream_text(OWNER_ONLY_MESSAGE, delay):
                yield ev
            return

        topic, lesson, err_msg = await self._resolve_status_change_target(req, content, page_context, session_ctx)
        if err_msg is not None or topic is None or lesson is None:
            async for ev in self._stream_text(err_msg or "", delay):
                yield ev
            return

        current_status = _status_of(lesson)
        old_label = LESSON_STATUS_LABEL.get(current_status, current_status)
        new_label = LESSON_STATUS_LABEL.get(req.new_status, req.new_status)
        session_ctx.pending_status_change = {
            "item_id": lesson.get("id"),
            "item_title": lesson.get("title"),
            "topic_slug": topic.get("slug"),
            "old_status": current_status,
            "new_status": req.new_status,
        }
        preview_text = (
            f"🔄 **Đổi trạng thái bài học**\n\n"
            f"- **Bài:** {lesson.get('title')}\n"
            f"- **Topic:** {topic.get('title')}\n"
            f"- **Trạng thái cũ:** {old_label}\n"
            f"- **Trạng thái mới:** {new_label}\n\n"
            f"👉 Bấm **[✅ Xác nhận thực hiện]** (hoặc gõ **ok**) để cập nhật, hoặc bấm **[❌ Hủy bỏ]** để hủy bỏ."
        )
        yield build_action_preview_event(
            action_id=session_ctx.session_id,
            kind="status_change",
            preview=preview_text,
        )
        async for ev in self._stream_text(preview_text, delay):
            yield ev

    async def _build_status_query_reply(
        self,
        adapter,
        content: str,
        page_context,
        session_ctx,
        is_kwn: bool,
        is_rev: bool,
    ) -> tuple[str, str]:
        topic = await self._resolve_target_topic(None, content, page_context, session_ctx)
        items = topic.get("items") or [] if topic else await _all_owner_items(adapter)
        topic_title = topic.get("title") if topic else None
        if is_kwn:
            scope_label = str(topic_title or (topic.get("slug") if topic else "") or "toàn bộ kho kiến thức")
            learning, target = filter_and_sort_next_lessons(items)
            return "what_i_know", format_what_i_know_reply(filter_known_lessons(items), scope_label, learning, target)
        if is_rev:
            sorted_review = filter_and_sort_review_lessons(items)
            return "review", format_review_reply(sorted_review, topic_title) if topic else format_review_reply(sorted_review)
        learning, target = filter_and_sort_next_lessons(items)
        return (
            "next_learning",
            format_next_learning_reply(learning, target, topic_title) if topic else format_next_learning_reply(learning, target),
        )

    async def handle_lesson_status_query(
        self,
        *,
        content: str,
        page_context,
        session_ctx,
        delay: float,
        outcome: dict,
    ) -> AsyncGenerator[dict, None]:
        """Handle (a), (b), (c): read-only questions about the Owner's lesson status.

        Runs after the router, for sub_intent LESSON_STATUS. Leaves outcome["handled"] False for a message none of
        the three cues reads, so the caller falls back to the search.
        """
        is_rev = asks_review(content)
        is_nxt = asks_next_learning(content)
        is_kwn = asks_what_i_know(content)

        if not (is_rev or is_nxt or is_kwn):
            return

        outcome["handled"] = True
        if not is_owner():
            async for ev in self._stream_text(OWNER_ONLY_MESSAGE, delay):
                yield ev
            return

        query_kind, reply = await self._build_status_query_reply(
            get_adapter(), content, page_context, session_ctx, is_kwn, is_rev
        )
        yield {"type": "tool_start", "name": "get_lesson_status", "args": {"query": query_kind}}
        yield {"type": "tool_end", "name": "get_lesson_status", "result": reply}
        async for ev in self._stream_text(reply, delay):
            yield ev
