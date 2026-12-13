"""Owner-only JSON retrieval and action-queue endpoints for CGent stdio MCP (ADR-0027).

Provides zero-LLM structured responses over HybridRagEngine, FSRS-lite review queues,
contradiction signals, and GitHub Techstack Radar so IDE Coding Agents consume clean JSON.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
import logging
from typing import Any, Sequence

import httpx

from rag_service.api.schemas import (
    McpActionLessonItem,
    McpActionQueueRequest,
    McpActionQueueResponse,
    McpContradictionItem,
    McpPassageItem,
    McpQuizGapItem,
    McpRadarSummary,
    McpRetrievedItem,
    McpRetrieveRequest,
    McpRetrieveResponse,
)
from rag_service.config import settings
from rag_service.domains.roadmap.lesson_status import (
    _all_owner_items,
    _status_of,
    filter_and_sort_next_lessons,
    split_due_and_upcoming_reviews,
)
from rag_service.domains.roadmap.retrieval.engine import (
    PASSAGE_CONTEXT_CHARS,
    knowledge_href,
    lesson_href,
    rag_engine,
)
from rag_service.domains.roadmap.retrieval.ingestion import ITEM_CONTEXT_CHARS, KnowledgeDocument
from rag_service.domains.roadmap.techstack_radar import (
    analyze_techstack_radar,
    collect_memory_techstack,
    fetch_github_radar_scan,
)
from rag_service.tools import get_adapter

log = logging.getLogger(__name__)

SIGNALS_TIMEOUT_SECONDS = 8.0
STALE_LEARNING_DAYS = 14


def _clip_text(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit].rstrip() + "…"


def _extract_doc_passages(doc: KnowledgeDocument) -> list[McpPassageItem]:
    if doc.passages:
        return [
            McpPassageItem(
                heading=str(p.get("heading")) if p.get("heading") else None,
                anchor=str(p.get("anchor")) if p.get("anchor") else None,
                text=_clip_text(str(p.get("text") or ""), PASSAGE_CONTEXT_CHARS),
            )
            for p in doc.passages
            if str(p.get("text") or "").strip()
        ]
    body = (doc.content_text or doc.description or "").strip()
    if not body:
        return []
    return [McpPassageItem(heading=None, anchor=None, text=_clip_text(body, ITEM_CONTEXT_CHARS))]


async def run_mcp_retrieve(req: McpRetrieveRequest) -> McpRetrieveResponse:
    """Run zero-LLM hybrid retrieval (BM25 + 3072d Gemini cosine) and return structured passages."""
    topic_filter = (req.topic_slug or "").strip().lower()
    matches = await rag_engine.search_live_knowledge(
        req.query,
        limit=req.limit,
        topic_slug=topic_filter or None,
    )

    items: list[McpRetrievedItem] = []
    for doc, score in matches:
        if doc.doc_type not in ("item", "topic"):
            continue
        if topic_filter and doc.topic_slug.lower() != topic_filter:
            continue
        href = lesson_href(doc) if doc.doc_type == "item" else knowledge_href(doc)
        items.append(
            McpRetrievedItem(
                doc_type="topic" if doc.doc_type == "topic" else "item",
                lesson_id=doc.id,
                lesson_slug=doc.item_slug or (doc.id if doc.doc_type == "item" else None),
                topic_slug=doc.topic_slug,
                topic_title=doc.topic_title,
                section=doc.section,
                title=doc.title,
                href=href,
                score=round(float(score), 4),
                passages=_extract_doc_passages(doc),
            )
        )
        if len(items) >= req.limit:
            break

    health = rag_engine.index_status()
    return McpRetrieveResponse(index_ready=bool(health.get("synced")), items=items)


def _to_action_lesson(item: dict[str, Any]) -> McpActionLessonItem:
    lid = str(item.get("id") or "")
    raw_ivl = item.get("reviewIntervalDays")
    ivl = float(raw_ivl) if isinstance(raw_ivl, (int, float)) else None
    return McpActionLessonItem(
        lesson_id=lid,
        lesson_slug=str(item.get("slug") or lid),
        topic_slug=str(item.get("topic_slug") or item.get("roadmapSlug") or ""),
        topic_title=str(item.get("topic_title") or item.get("roadmapTitle") or ""),
        section=str(item["section"]) if item.get("section") else None,
        title=str(item.get("title") or lid),
        status=_status_of(item),
        next_review_at=str(item["nextReviewAt"]) if item.get("nextReviewAt") else None,
        review_interval_days=ivl,
        status_updated_at=str(item["statusUpdatedAt"]) if item.get("statusUpdatedAt") else None,
    )


def _filter_stale_learning(learning_items: Sequence[dict[str, Any]], now: datetime) -> list[dict[str, Any]]:
    cutoff_iso = (now - timedelta(days=STALE_LEARNING_DAYS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    stale: list[dict[str, Any]] = []
    regular: list[dict[str, Any]] = []
    for item in learning_items:
        stamp = str(item.get("statusUpdatedAt") or item.get("updatedAt") or "").strip()
        if not stamp or stamp <= cutoff_iso:
            stale.append(item)
        else:
            regular.append(item)
    return [*stale, *regular]


async def _fetch_nextjs_signals(topic_slug: str | None, limit: int) -> tuple[list[McpContradictionItem], list[str], int]:
    base_url = settings.nextjs_api_base_url.rstrip("/")
    admin_key = (settings.admin_api_key or "").strip()
    if not base_url or not admin_key:
        return [], [], 0

    params: dict[str, Any] = {"limit": limit}
    if topic_slug:
        params["topicSlug"] = topic_slug
    headers = {"x-admin-key": admin_key}
    try:
        async with httpx.AsyncClient(base_url=base_url, headers=headers, timeout=SIGNALS_TIMEOUT_SECONDS) as client:
            resp = await client.get("/api/v1/roadmaps/signals", params=params)
    except httpx.HTTPError as exc:
        log.debug("mcp_bridge: signals fetch failed: %s", exc)
        return [], [], 0

    if resp.status_code != 200 or not resp.headers.get("content-type", "").startswith("application/json"):
        return [], [], 0
    body = resp.json()
    if not isinstance(body, dict):
        return [], [], 0

    contradicts = [
        McpContradictionItem(
            lesson_id=str(row.get("lessonId") or ""),
            lesson_slug=str(row.get("lessonSlug") or row.get("lessonId") or ""),
            title=str(row.get("title") or ""),
            roadmap_slug=str(row.get("roadmapSlug") or ""),
            roadmap_title=str(row.get("roadmapTitle") or ""),
            related_lesson_id=str(row.get("relatedLessonId") or ""),
            related_lesson_slug=str(row.get("relatedLessonSlug") or row.get("relatedLessonId") or ""),
            related_title=str(row.get("relatedTitle") or ""),
            status=str(row.get("status") or "pending_review"),
            note=str(row["note"]) if row.get("note") else None,
        )
        for row in (body.get("contradicts") or [])
        if isinstance(row, dict) and row.get("lessonId")
    ]
    prereq_ids = [str(pid) for pid in (body.get("prerequisiteIds") or []) if str(pid).strip()]
    pending_news = int(body.get("pendingNewsCount") or 0)
    return contradicts, prereq_ids, pending_news


async def _build_radar_summary(all_items: Sequence[dict[str, Any]]) -> McpRadarSummary:
    gh_scan = await fetch_github_radar_scan()
    mem_tech = await collect_memory_techstack()
    combined_tech = [*gh_scan.detected_tech, *mem_tech]
    if gh_scan.ok and gh_scan.repos:
        source_summary = f"GitHub @{gh_scan.account_login} ({len(gh_scan.repos)} repo)"
        if mem_tech:
            source_summary += f" + {len(mem_tech)} mục Memory"
    elif mem_tech:
        source_summary = f"Owner Memory ({len(mem_tech)} mục techstack)"
    else:
        source_summary = "Chưa có nguồn techstack"
    analysis = analyze_techstack_radar(
        combined_tech,
        all_items,
        source_summary,
        tech_versions=gh_scan.tech_versions,
    )
    return McpRadarSummary(
        source_summary=analysis.source_summary,
        known_tech=list(analysis.known_tech),
        in_progress_tech=list(analysis.in_progress_tech),
        missing_gaps=list(analysis.missing_gaps),
        version_drift=[
            f"{d.tech} v{d.repo_major} (Lesson: v{d.lesson_major} — {d.lesson_title})"
            for d in analysis.version_drift
        ],
    )


async def _fetch_quiz_concept_gaps(
    topic_slug: str | None, limit: int
) -> list[McpQuizGapItem]:
    base_url = settings.nextjs_api_base_url.rstrip("/")
    admin_key = (settings.admin_api_key or "").strip()
    if not base_url or not admin_key:
        return []

    headers = {"x-admin-key": admin_key}
    params = {"eventType": "quiz_concept_gap", "limit": min(50, max(limit * 2, 20))}
    try:
        async with httpx.AsyncClient(base_url=base_url, headers=headers, timeout=SIGNALS_TIMEOUT_SECONDS) as client:
            resp = await client.get("/api/v1/memories/activity-events", params=params)
    except httpx.HTTPError as exc:
        log.debug("mcp_bridge: quiz_concept_gap fetch failed: %s", exc)
        return []

    if resp.status_code != 200 or not resp.headers.get("content-type", "").startswith("application/json"):
        return []
    body = resp.json()
    events = body.get("events") if isinstance(body, dict) else None
    if not isinstance(events, list):
        return []

    topic_filter = (topic_slug or "").strip().lower()
    gaps: list[McpQuizGapItem] = []
    for ev in events:
        if not isinstance(ev, dict):
            continue
        ev_topic = str(ev.get("topicSlug") or "").strip() or None
        if topic_filter and (ev_topic or "").lower() != topic_filter:
            continue
        summary = str(ev.get("summary") or "").strip()
        if not summary:
            continue
        gaps.append(
            McpQuizGapItem(
                id=str(ev.get("id") or ""),
                topic_slug=ev_topic,
                lesson_id=str(ev.get("entityId") or "").strip() or None,
                summary=summary,
                created_at=str(ev.get("createdAt") or "").strip() or None,
            )
        )
        if len(gaps) >= limit:
            break
    return gaps


async def run_mcp_action_queue(req: McpActionQueueRequest) -> McpActionQueueResponse:
    """Aggregate /digest, /radar, quiz gaps, and contradiction signals as structured JSON for IDE agents."""
    topic_filter = (req.topic_slug or "").strip().lower()
    all_items = await _all_owner_items(get_adapter())
    scoped_items = (
        [
            it
            for it in all_items
            if str(it.get("topic_slug") or it.get("roadmapSlug") or "").lower() == topic_filter
        ]
        if topic_filter
        else all_items
    )

    contradicts, prereq_ids, pending_news_count = await _fetch_nextjs_signals(
        req.topic_slug, req.limit
    )

    due_reviews: list[McpActionLessonItem] = []
    stale_learning: list[McpActionLessonItem] = []
    next_targets: list[McpActionLessonItem] = []
    quiz_gaps: list[McpQuizGapItem] = []
    if req.scope in ("all", "digest"):
        now = datetime.now(UTC)
        now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        due_raw, _ = split_due_and_upcoming_reviews(scoped_items, now_iso=now_iso)
        learning_raw, target_raw = filter_and_sort_next_lessons(scoped_items, prerequisite_ids=prereq_ids)
        ordered_learning = _filter_stale_learning(learning_raw, now)
        due_reviews = [_to_action_lesson(it) for it in due_raw[: req.limit]]
        stale_learning = [_to_action_lesson(it) for it in ordered_learning[: req.limit]]
        next_targets = [_to_action_lesson(it) for it in target_raw[: req.limit]]
        quiz_gaps = await _fetch_quiz_concept_gaps(req.topic_slug, req.limit)

    radar: McpRadarSummary | None = None
    if req.scope in ("all", "radar"):
        radar = await _build_radar_summary(all_items)

    return McpActionQueueResponse(
        scope=req.scope,
        due_reviews=due_reviews,
        stale_learning=stale_learning,
        next_targets=next_targets,
        contradicts=contradicts if req.scope in ("all", "digest", "contradicts") else [],
        quiz_gaps=quiz_gaps,
        radar=radar,
        pending_news_count=pending_news_count,
    )
