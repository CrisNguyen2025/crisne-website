from __future__ import annotations

import asyncio
import json
import re
from typing import Any, Sequence

from rag_service.domains.roadmap.retrieval.engine import rag_engine
from rag_service.domains.roadmap.retrieval.relevance import fold

_VERSION_RE = re.compile(r"\b(?:v?\d+\.\d+(?:\.\d+)?|release|changelog|breaking\s+change|deprecat\w*)\b", re.IGNORECASE)
_STOPWORDS = {
    "va",
    "cua",
    "trong",
    "cho",
    "voi",
    "the",
    "and",
    "for",
    "with",
    "from",
    "how",
    "what",
    "bai",
    "hoc",
    "huong",
    "dan",
    "tong",
    "quan",
}


def _tokens(text: str) -> set[str]:
    return {
        tok
        for tok in re.findall(r"[a-z0-9.+#-]{2,}", fold(text))
        if tok not in _STOPWORDS and not tok.isdigit()
    }


def _is_duplicate_candidate(news_title: str, lesson_title: str) -> bool:
    folded_news = fold(news_title).strip()
    folded_lesson = fold(lesson_title).strip()
    if not folded_news or not folded_lesson:
        return False
    if folded_news == folded_lesson or folded_lesson in folded_news or folded_news in folded_lesson:
        return True
    news_tokens = _tokens(news_title)
    lesson_tokens = _tokens(lesson_title)
    if not news_tokens or not lesson_tokens:
        return False
    overlap = len(news_tokens & lesson_tokens) / max(1, min(len(news_tokens), len(lesson_tokens)))
    return overlap >= 0.75


def _has_version_update_signal(news_text: str, lesson_title: str) -> bool:
    if not _VERSION_RE.search(news_text):
        return False
    lesson_tokens = _tokens(lesson_title)
    news_tokens = _tokens(news_text)
    return bool(lesson_tokens and (lesson_tokens & news_tokens))


def _collect_concept_matches(
    raw_matches: Sequence[tuple[Any, float]],
    *,
    title: str,
    signal_text: str,
    preferred_topic_slug: str | None,
    capped_limit: int,
) -> dict[str, Any]:
    suggested_topic_slug: str | None = preferred_topic_slug.strip() if preferred_topic_slug else None
    suggested_topic_title: str | None = None
    suggested_section: str | None = None
    matches: list[dict[str, Any]] = []

    for doc, score in raw_matches:
        doc_type = getattr(doc, "doc_type", "")
        topic_slug = getattr(doc, "topic_slug", None)
        topic_title = getattr(doc, "topic_title", None) or getattr(doc, "title", None)
        if doc_type == "topic":
            if topic_slug and (suggested_topic_slug is None or (topic_slug == suggested_topic_slug and not suggested_topic_title)):
                suggested_topic_slug = topic_slug
                suggested_topic_title = getattr(doc, "title", topic_slug)
            continue
        if doc_type != "item":
            continue

        section = getattr(doc, "section", None)
        if topic_slug and (suggested_topic_slug is None or (topic_slug == suggested_topic_slug and not suggested_topic_title)):
            suggested_topic_slug = topic_slug
            suggested_topic_title = topic_title
            if suggested_section is None:
                suggested_section = section
        elif suggested_topic_slug == topic_slug and suggested_section is None and section:
            suggested_section = section

        if len(matches) >= capped_limit:
            continue

        lesson_title = str(getattr(doc, "title", ""))
        lesson_slug = str(getattr(doc, "item_slug", None) or getattr(doc, "id", ""))
        matches.append(
            {
                "lesson_id": str(getattr(doc, "id", "")),
                "lesson_slug": lesson_slug,
                "title": lesson_title,
                "topic_slug": str(topic_slug or ""),
                "topic_title": str(topic_title or topic_slug or ""),
                "section": section,
                "score": round(float(score), 4),
                "duplicate_warning": _is_duplicate_candidate(title, lesson_title),
                "version_update_hint": _has_version_update_signal(signal_text, lesson_title),
            }
        )

    return {
        "suggested_topic_slug": suggested_topic_slug,
        "suggested_topic_title": suggested_topic_title or suggested_topic_slug,
        "suggested_section": suggested_section,
        "matches": matches,
    }


async def match_concept_to_lessons(
    *,
    title: str,
    summary: str = "",
    keywords: Sequence[str] = (),
    preferred_topic_slug: str | None = None,
    limit: int = 5,
    engine: Any = None,
) -> dict[str, Any]:
    """Match a standalone concept or news payload against live roadmap topics and lessons."""
    active_engine = engine if engine is not None else rag_engine
    clean_keywords = [str(k).strip() for k in keywords if str(k).strip()][:10]
    parts = [title.strip(), summary.strip(), *clean_keywords]
    query = " ".join(p for p in parts if p).strip()[:1000]
    if not query:
        return {
            "suggested_topic_slug": preferred_topic_slug or None,
            "suggested_topic_title": None,
            "suggested_section": None,
            "matches": [],
        }

    capped_limit = max(1, min(int(limit), 10))
    raw_matches = await active_engine.search_live_knowledge(query, limit=max(capped_limit * 2, 8))
    return _collect_concept_matches(
        raw_matches,
        title=title,
        signal_text=f"{title} {summary}",
        preferred_topic_slug=preferred_topic_slug,
        capped_limit=capped_limit,
    )


async def match_news_to_lessons(
    *,
    title: str,
    tldr: str = "",
    takeaways: Sequence[str] = (),
    tags: Sequence[str] = (),
    limit: int = 5,
    engine: Any = None,
) -> dict[str, Any]:
    """Match a news item against live lessons; delegates to match_concept_to_lessons."""
    return await match_concept_to_lessons(
        title=title,
        summary=tldr,
        keywords=(*takeaways[:5], *tags[:5]),
        limit=limit,
        engine=engine,
    )


async def advise_concept_promotion(
    *,
    title: str,
    summary: str = "",
    keywords: Sequence[str] = (),
    preferred_topic_slug: str | None = None,
    duplicate_threshold: float = 0.85,
    limit: int = 5,
    engine: Any = None,
) -> dict[str, Any]:
    """Decide whether a concept should append to an existing lesson or create a target lesson + relations."""
    matched = await match_concept_to_lessons(
        title=title,
        summary=summary,
        keywords=keywords,
        preferred_topic_slug=preferred_topic_slug,
        limit=limit,
        engine=engine,
    )
    matches: list[dict[str, Any]] = matched["matches"]
    duplicate_match = next(
        (m for m in matches if m.get("duplicate_warning") or float(m.get("score", 0.0)) >= duplicate_threshold),
        None,
    )
    if duplicate_match is not None:
        related = [m for m in matches if m["lesson_id"] != duplicate_match["lesson_id"]][:3]
        return {
            "mode": "append",
            "target_lesson": duplicate_match,
            "target_topic_slug": duplicate_match["topic_slug"] or matched["suggested_topic_slug"],
            "target_topic_title": duplicate_match["topic_title"] or matched["suggested_topic_title"],
            "target_section": duplicate_match["section"] or matched["suggested_section"],
            "related_lessons": related,
            "matches": matches,
        }

    target_topic_slug = preferred_topic_slug or matched["suggested_topic_slug"]
    target_topic_title = (
        matched["suggested_topic_title"]
        if (not preferred_topic_slug or preferred_topic_slug == matched["suggested_topic_slug"])
        else preferred_topic_slug
    )
    return {
        "mode": "create",
        "target_lesson": None,
        "target_topic_slug": target_topic_slug,
        "target_topic_title": target_topic_title,
        "target_section": matched["suggested_section"],
        "related_lessons": matches[:3],
        "matches": matches,
    }


def _slugify_label(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", fold(text).lower()).strip("-")
    return cleaned[:64] or "new-group"


def _collect_live_topic_catalog(engine: Any) -> list[dict[str, Any]]:
    docs = getattr(engine, "documents", None) or []
    topics: dict[str, dict[str, Any]] = {}
    for doc in docs:
        doc_type = getattr(doc, "doc_type", "")
        slug = getattr(doc, "topic_slug", None)
        if not slug:
            continue
        if doc_type == "topic":
            entry = topics.setdefault(
                slug,
                {
                    "slug": slug,
                    "title": str(getattr(doc, "title", slug) or slug),
                    "sections": [],
                },
            )
            entry["title"] = str(getattr(doc, "title", slug) or slug)
        elif doc_type == "item":
            topic_title = str(getattr(doc, "topic_title", None) or slug)
            entry = topics.setdefault(
                slug,
                {"slug": slug, "title": topic_title, "sections": []},
            )
            sec = getattr(doc, "section", None)
            if isinstance(sec, str) and sec.strip() and sec.strip() not in entry["sections"]:
                entry["sections"].append(sec.strip())
    return list(topics.values())


def _item_field(item: Any, key: str, default: Any = "") -> Any:
    if isinstance(item, dict):
        return item.get(key, default)
    return getattr(item, key, default)


def _prune_singleton_new_topics(groups: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Drop singleton new_topic suggestions so unrelated links stay as Tham khảo lẻ."""
    topic_counts: dict[str, int] = {}
    for g in groups.values():
        if g.get("kind") == "new_topic":
            key = str(g.get("group_key") or "")
            topic_counts[key] = topic_counts.get(key, 0) + 1
    return {
        item_id: g
        for item_id, g in groups.items()
        if g.get("kind") != "new_topic" or topic_counts.get(str(g.get("group_key") or ""), 0) >= 2
    }


def _fallback_group_by_tags(
    items: Sequence[Any],
    catalog: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Deterministic tag-based grouping fallback when LLM is unavailable."""
    topic_by_fold = {fold(t["title"]): t for t in catalog}
    groups: dict[str, dict[str, Any]] = {}
    for item in items:
        item_id = str(_item_field(item, "news_item_id", "") or "")
        tags = _item_field(item, "tags", []) or []
        if not item_id or not tags:
            continue
        primary_tag = str(tags[0]).strip()
        if not primary_tag:
            continue
        label = primary_tag.replace("-", " ").title()
        matched_topic = topic_by_fold.get(fold(label))
        if matched_topic:
            groups[item_id] = {
                "kind": "new_section",
                "group_key": f"sec:{matched_topic['slug']}:{_slugify_label(label)}",
                "group_label": f"{matched_topic['title']} › {label}",
                "topic_slug": matched_topic["slug"],
                "topic_title": matched_topic["title"],
                "section": label,
            }
        else:
            slug = _slugify_label(label)
            groups[item_id] = {
                "kind": "new_topic",
                "group_key": f"topic:{slug}",
                "group_label": label,
                "topic_slug": slug,
                "topic_title": label,
                "section": None,
            }
    return _prune_singleton_new_topics(groups)


def _extract_json_array(raw_text: str) -> list[dict[str, Any]] | None:
    text = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if fence_match:
        text = fence_match.group(1).strip()
    start = text.find("[")
    end = text.rfind("]")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        parsed = json.loads(text[start : end + 1])
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, list) else None


def _normalize_llm_group_entries(
    entries: list[dict[str, Any]],
    catalog: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    topic_by_slug = {t["slug"]: t for t in catalog}
    topic_by_title = {fold(t["title"]): t for t in catalog}
    result: dict[str, dict[str, Any]] = {}

    for entry in entries:
        if not isinstance(entry, dict):
            continue
        item_id = str(entry.get("news_item_id") or "").strip()
        if not item_id:
            continue
        raw_kind = str(entry.get("kind") or "").strip().lower()
        raw_topic_slug = str(entry.get("topic_slug") or "").strip()
        raw_topic_title = str(entry.get("topic_title") or "").strip()
        raw_section = str(entry.get("section") or "").strip() or None

        existing_topic = topic_by_slug.get(raw_topic_slug) or topic_by_title.get(
            fold(raw_topic_title)
        )
        if raw_kind == "new_section" and existing_topic and raw_section:
            sec_slug = _slugify_label(raw_section)
            result[item_id] = {
                "kind": "new_section",
                "group_key": f"sec:{existing_topic['slug']}:{sec_slug}",
                "group_label": f"{existing_topic['title']} › {raw_section}",
                "topic_slug": existing_topic["slug"],
                "topic_title": existing_topic["title"],
                "section": raw_section[:120],
            }
            continue

        topic_label = (raw_topic_title or raw_section or "").strip()
        if not topic_label:
            continue
        topic_slug = _slugify_label(topic_label)
        result[item_id] = {
            "kind": "new_topic",
            "group_key": f"topic:{topic_slug}",
            "group_label": topic_label[:120],
            "topic_slug": topic_slug,
            "topic_title": topic_label[:120],
            "section": raw_section[:120] if raw_section and raw_section != topic_label else None,
        }
    return result


async def suggest_news_groups(
    items: Sequence[Any],
    *,
    llm: Any = None,
    engine: Any = None,
) -> dict[str, dict[str, Any]]:
    """Group unmatched/weak-match news items into proposed new Sections or new Topics."""
    if not items:
        return {}
    active_engine = engine if engine is not None else rag_engine
    catalog = _collect_live_topic_catalog(active_engine)

    if llm is None or not hasattr(llm, "ainvoke"):
        return _fallback_group_by_tags(items, catalog)

    compact_items = [
        {
            "news_item_id": str(_item_field(it, "news_item_id", "") or ""),
            "title": str(_item_field(it, "title", "") or "")[:200],
            "tldr": str(_item_field(it, "tldr", "") or "")[:280],
            "tags": list(_item_field(it, "tags", []) or [])[:6],
        }
        for it in items
    ]
    prompt = (
        "Bạn là trợ lý phân loại kho kiến thức kỹ thuật theo cấu trúc Topic -> Section -> Lesson.\n"
        "Dưới đây là danh sách Topic & Section hiện có:\n"
        f"{json.dumps(catalog, ensure_ascii=False)}\n\n"
        "Với mỗi bài tin chưa khớp Lesson dưới đây, hãy gom nhóm theo concept và đề xuất:\n"
        '- kind="new_section" nếu hợp một Topic có sẵn nhưng cần Section mới (ghi rõ topic_slug hiện có và section mới ngắn gọn 2-5 từ).\n'
        '- kind="new_topic" nếu lệch hẳn các Topic hiện có (ghi rõ topic_title mới 2-4 từ và section tuỳ chọn).\n'
        "Các bài cùng concept phải dùng chung tên topic_title / section y hệt nhau để gom thành 1 cụm.\n"
        "Chỉ trả về JSON array hợp lệ dạng:\n"
        '[{"news_item_id":"...","kind":"new_section|new_topic","topic_slug":"...","topic_title":"...","section":"..."}]\n\n'
        f"Danh sách bài:\n{json.dumps(compact_items, ensure_ascii=False)}"
    )

    try:
        response = await asyncio.wait_for(llm.ainvoke(prompt), timeout=10.0)
        content = getattr(response, "content", response)
        if isinstance(content, list):
            raw_text = " ".join(
                str(part.get("text", "") if isinstance(part, dict) else part)
                for part in content
            )
        else:
            raw_text = str(content or "")
        entries = _extract_json_array(raw_text)
        if not entries:
            return _fallback_group_by_tags(items, catalog)
        normalized = _prune_singleton_new_topics(_normalize_llm_group_entries(entries, catalog))
        return normalized or _fallback_group_by_tags(items, catalog)
    except Exception:
        return _fallback_group_by_tags(items, catalog)
