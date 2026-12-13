"""Phase 8 tests: CB-2 topic_slug pre-filter, Owner-only graph hints, and CB-3 quiz_concept_gap."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest

from rag_service.api.schemas import McpActionQueueRequest
from rag_service.config import settings
from rag_service.core.orchestration.sources import SourceDeps, answer_from_sources
from rag_service.core.retrieval.hybrid import _embedding_key
from rag_service.domains.roadmap.mcp_bridge import run_mcp_action_queue
from rag_service.domains.roadmap.profile import _roadmap_document
from rag_service.domains.roadmap.quiz_commands import QuizCommands
from rag_service.domains.roadmap.retrieval.engine import ROADMAP_TEXT_FIELDS, roadmap_store
from rag_service.domains.roadmap.retrieval.graph_context import OwnerGraphContextStore
from rag_service.domains.roadmap.retrieval.ingestion import KnowledgeDocument


class _DeterministicEmbedder:
    def embed_query(self, text: str) -> list[float]:
        return [1.0, 0.0, 0.0]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [[1.0, 0.0, 0.0] for _ in texts]


def _doc(doc_id: str, title: str, topic_slug: str, body: str) -> KnowledgeDocument:
    return KnowledgeDocument(
        id=doc_id,
        doc_type="item",
        title=title,
        topic_slug=topic_slug,
        topic_title=topic_slug.upper(),
        item_slug=doc_id,
        section="Core",
        description=body,
        content_text=body,
        searchable_text=f"{title} {body}",
    )


def test_hybrid_store_prefilters_topic_slug_and_preserves_embedding_key():
    key_before = _embedding_key("Next.js App Router")
    assert key_before == _embedding_key("Next.js App Router")
    assert "topic_slug" in ROADMAP_TEXT_FIELDS

    store = roadmap_store()
    store._embedder = _DeterministicEmbedder()

    # Large topic documents saturate global top-k if not pre-filtered
    docs = [
        _doc(f"big-{i}", f"Hybrid Caching Pattern {i}", "large-topic", "Hybrid caching strategy")
        for i in range(6)
    ]
    small_doc = _doc(
        "small-1",
        "Hybrid Caching in Small Topic",
        "tiny-topic",
        "Hybrid caching strategy for edge workers",
    )
    store.index_documents([*docs, small_doc])
    for d in docs:
        store._vectors[d.id] = [0.99, 0.1, 0.0]
    store._vectors[small_doc.id] = [0.85, 0.1, 0.0]

    global_hits = store.hybrid_search("Hybrid caching", limit=2)
    assert all(d.topic_slug == "large-topic" for d, _ in global_hits)

    scoped_hits = store.hybrid_search(
        "Hybrid caching", limit=2, where={"topic_slug": "tiny-topic"}
    )
    assert len(scoped_hits) == 1
    assert scoped_hits[0][0].id == "small-1"
    assert scoped_hits[0][0].topic_slug == "tiny-topic"


@pytest.mark.asyncio
async def test_graph_context_enrichment_is_owner_only():
    store = OwnerGraphContextStore(ttl_seconds=60.0)
    store._ingest_payload(
        {
            "contradicts": [
                {
                    "lessonId": "l-main",
                    "roadmapSlug": "ai",
                    "relatedLessonId": "l-v2",
                    "relatedLessonSlug": "sdk-v2",
                    "relatedTitle": "AI SDK v2",
                    "note": "v1 deprecated",
                }
            ],
            "prerequisiteEdges": [
                {
                    "prerequisiteLessonId": "l-pre",
                    "prerequisiteSlug": "vector-basics",
                    "prerequisiteTitle": "Vector Basics",
                    "prerequisiteRoadmapSlug": "ai",
                    "prerequisiteStatus": "target",
                    "dependentLessonId": "l-main",
                },
                {
                    "prerequisiteLessonId": "l-done",
                    "prerequisiteSlug": "python-basics",
                    "prerequisiteTitle": "Python Basics",
                    "prerequisiteRoadmapSlug": "ai",
                    "prerequisiteStatus": "known",
                    "dependentLessonId": "l-main",
                },
            ],
        }
    )

    sample = _doc("l-main", "Hybrid Search", "ai", "BM25 + dense vectors.")

    class _NoopPipeline:
        def available(self, _llm: Any) -> bool:
            return False

    seen_contexts: list[str] = []

    def _format_ctx(matches: list[tuple[Any, float]]) -> str:
        ctx_docs = [_roadmap_document(doc, score) for doc, score in matches]
        joined = "\n".join(c.body for c in ctx_docs)
        seen_contexts.append(joined)
        return joined

    async def _search(_q: str, limit: int = 4):
        return [(sample, 0.92)]

    deps = SourceDeps(
        search=_search,
        format_context=_format_ctx,
        href_of=lambda d: f"/ai/{d.item_slug}",
        item_fields=lambda d: {"id": d.id, "title": d.title},
        trace_fields=lambda d: {"id": d.id, "title": d.title},
        no_match_reply=lambda _o: "empty",
        retrieval_error_reply="error",
        pipeline=_NoopPipeline(),
        enrich_owner_matches=store.enrich_matches,
    )

    visitor_events = [
        ev
        async for ev in answer_from_sources(
            query="Hybrid Search",
            session_id="s-visitor",
            owner=False,
            delay=0,
            llm=None,
            deps=deps,
        )
    ]
    assert visitor_events
    assert "Cảnh báo mâu thuẫn" not in seen_contexts[0]
    assert "Bài tiên quyết chưa nắm" not in seen_contexts[0]

    owner_events = [
        ev
        async for ev in answer_from_sources(
            query="Hybrid Search",
            session_id="s-owner",
            owner=True,
            delay=0,
            llm=None,
            deps=deps,
        )
    ]
    assert owner_events
    assert "Cảnh báo mâu thuẫn / cần rà soát: xung đột với bài AI SDK v2 (/ai/sdk-v2) — v1 deprecated" in seen_contexts[1]
    assert "Bài tiên quyết chưa nắm: Vector Basics (/ai/vector-basics, trạng thái: target)" in seen_contexts[1]
    assert "Python Basics" not in seen_contexts[1]


@pytest.mark.asyncio
async def test_quiz_readonly_records_concept_gap_and_surfaces_in_action_queue(monkeypatch):
    monkeypatch.setattr(settings, "cbot_readonly_mode", True)
    monkeypatch.setattr(settings, "nextjs_api_base_url", "https://cgent.example.com")
    monkeypatch.setattr(settings, "admin_api_key", "secret-admin-key")

    posted: list[dict[str, Any]] = []

    class _FakeHttpClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args) -> None:
            return None

        async def post(self, path: str, json: dict[str, Any] | None = None):
            posted.append({"path": path, "json": json})
            return httpx.Response(201, json={"event": {"id": "ev-1"}}, request=httpx.Request("POST", path))

        async def get(self, path: str, params: dict[str, Any] | None = None):
            if path == "/api/v1/memories/activity-events":
                return httpx.Response(
                    200,
                    json={
                        "events": [
                            {
                                "id": "ev-1",
                                "eventType": "quiz_concept_gap",
                                "topicSlug": "ai",
                                "entityId": "l-rag",
                                "summary": "Hybrid Search: thiếu ví dụ Reciprocal Rank Fusion",
                                "createdAt": "2026-12-13T10:00:00Z",
                            }
                        ]
                    },
                    headers={"content-type": "application/json"},
                    request=httpx.Request("GET", path),
                )
            return httpx.Response(
                200,
                json={"contradicts": [], "prerequisiteIds": [], "pendingNewsCount": 1},
                headers={"content-type": "application/json"},
                request=httpx.Request("GET", path),
            )

    monkeypatch.setattr(httpx, "AsyncClient", _FakeHttpClient)

    @dataclass
    class _StubCtx:
        pending_concept_promotion: Any = None

    quiz_host = QuizCommands()
    reply_parts: list[str] = []
    proposal = await quiz_host._maybe_prepare_quiz_followups(
        quiz={"lesson_id": "l-rag", "lesson_title": "Hybrid Search", "topic_slug": "ai"},
        gaps=["Thiếu ví dụ Reciprocal Rank Fusion"],
        reply_parts=reply_parts,
        session_ctx=_StubCtx(),
    )
    assert proposal is None
    assert len(posted) == 1
    assert posted[0]["path"] == "/api/v1/memories/activity-events"
    assert posted[0]["json"]["eventType"] == "quiz_concept_gap"
    assert posted[0]["json"]["topicSlug"] == "ai"
    assert any("Action Queue" in line for line in reply_parts)

    adapter = AsyncMock()
    adapter.list_topics.return_value = [{"slug": "ai", "title": "AI"}]
    adapter.get_topic.return_value = {
        "roadmap": {"slug": "ai", "title": "AI"},
        "items": [],
    }
    monkeypatch.setattr("rag_service.domains.roadmap.mcp_bridge.get_adapter", lambda: adapter)

    queue = await run_mcp_action_queue(McpActionQueueRequest(scope="digest", topic_slug="ai", limit=10))
    assert len(queue.quiz_gaps) == 1
    assert queue.quiz_gaps[0].id == "ev-1"
    assert "Reciprocal Rank Fusion" in queue.quiz_gaps[0].summary
