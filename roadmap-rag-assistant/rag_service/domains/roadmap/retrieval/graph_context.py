"""Owner-only knowledge graph hints (contradicts & incomplete prerequisites) for Cbot RAG."""

from __future__ import annotations

import logging
import time
from typing import Any

import httpx

from rag_service.config import settings

log = logging.getLogger(__name__)

_MAX_HINTS_PER_KIND = 2
_MAX_NOTE_CHARS = 140


def _clip_note(text: str | None) -> str:
    clean = " ".join(str(text or "").split()).strip()
    if len(clean) <= _MAX_NOTE_CHARS:
        return clean
    return clean[:_MAX_NOTE_CHARS].rstrip() + "…"


class OwnerGraphContextStore:
    """Short-TTL in-memory cache of Owner-only KnowledgeRelation warnings from Next.js /signals."""

    def __init__(self, ttl_seconds: float = 60.0, timeout_seconds: float = 2.5) -> None:
        self._ttl_seconds = ttl_seconds
        self._timeout_seconds = timeout_seconds
        self._loaded_at: float = 0.0
        self._contradictions_by_lesson: dict[str, list[str]] = {}
        self._prereqs_by_dependent: dict[str, list[str]] = {}

    def invalidate(self) -> None:
        self._loaded_at = 0.0

    def _is_fresh(self) -> bool:
        return self._loaded_at > 0.0 and (time.monotonic() - self._loaded_at) < self._ttl_seconds

    def _ingest_payload(self, body: dict[str, Any]) -> None:
        contradicts_map: dict[str, list[str]] = {}
        for row in body.get("contradicts") or []:
            if not isinstance(row, dict):
                continue
            lid = str(row.get("lessonId") or "").strip()
            other_title = str(row.get("relatedTitle") or "").strip()
            other_slug = str(row.get("relatedLessonSlug") or row.get("relatedLessonId") or "").strip()
            other_topic = str(row.get("roadmapSlug") or "").strip()
            if not lid or not other_title:
                continue
            href = f"/{other_topic}/{other_slug}" if other_topic and other_slug else ""
            note = _clip_note(row.get("note"))
            label = f"{other_title} ({href})" if href else other_title
            msg = f"⚠️ Cảnh báo mâu thuẫn / cần rà soát: xung đột với bài {label}"
            if note:
                msg += f" — {note}"
            contradicts_map.setdefault(lid, []).append(msg)

        prereqs_map: dict[str, list[str]] = {}
        for edge in body.get("prerequisiteEdges") or []:
            if not isinstance(edge, dict):
                continue
            dep_id = str(edge.get("dependentLessonId") or "").strip()
            pre_title = str(edge.get("prerequisiteTitle") or "").strip()
            pre_slug = str(edge.get("prerequisiteSlug") or edge.get("prerequisiteLessonId") or "").strip()
            pre_topic = str(edge.get("prerequisiteRoadmapSlug") or "").strip()
            pre_status = str(edge.get("prerequisiteStatus") or "target").strip()
            if not dep_id or not pre_title or pre_status == "known":
                continue
            href = f"/{pre_topic}/{pre_slug}" if pre_topic and pre_slug else ""
            loc = f"{href}, trạng thái: {pre_status}" if href else f"trạng thái: {pre_status}"
            prereqs_map.setdefault(dep_id, []).append(
                f"📌 Bài tiên quyết chưa nắm: {pre_title} ({loc})"
            )

        self._contradictions_by_lesson = contradicts_map
        self._prereqs_by_dependent = prereqs_map
        self._loaded_at = time.monotonic()

    async def refresh_if_needed(self) -> None:
        if self._is_fresh():
            return
        base_url = settings.nextjs_api_base_url.rstrip("/")
        admin_key = (settings.admin_api_key or "").strip()
        if not base_url or not admin_key:
            return
        try:
            async with httpx.AsyncClient(
                base_url=base_url,
                headers={"x-admin-key": admin_key},
                timeout=self._timeout_seconds,
            ) as client:
                resp = await client.get(
                    "/api/v1/roadmaps/signals",
                    params={"limit": 50, "includeEdges": "true"},
                )
        except Exception as exc:
            log.debug("graph_context: signals fetch skipped (%s)", exc)
            return
        if resp.status_code != 200 or not resp.headers.get("content-type", "").startswith("application/json"):
            return
        body = resp.json()
        if isinstance(body, dict):
            self._ingest_payload(body)

    def build_hints_for_lesson(self, lesson_id: str) -> list[str]:
        contradicts = self._contradictions_by_lesson.get(lesson_id, [])[:_MAX_HINTS_PER_KIND]
        prereqs = self._prereqs_by_dependent.get(lesson_id, [])[:_MAX_HINTS_PER_KIND]
        return [*contradicts, *prereqs]

    async def enrich_matches(self, matches: list[tuple[Any, float]]) -> list[tuple[Any, float]]:
        if not matches:
            return matches
        try:
            await self.refresh_if_needed()
        except Exception as exc:
            log.debug("graph_context: enrich skipped (%s)", exc)
            return matches
        if not self._contradictions_by_lesson and not self._prereqs_by_dependent:
            return matches

        enriched: list[tuple[Any, float]] = []
        for doc, score in matches:
            if getattr(doc, "doc_type", "") == "item" and getattr(doc, "id", None):
                hints = self.build_hints_for_lesson(str(doc.id))
                if hints and hasattr(doc, "model_copy"):
                    doc = doc.model_copy(update={"graph_hints": hints})
            enriched.append((doc, score))
        return enriched


owner_graph_context_store = OwnerGraphContextStore()
