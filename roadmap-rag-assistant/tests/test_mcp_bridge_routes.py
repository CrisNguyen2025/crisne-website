# ruff: noqa: S101
"""Tests for Owner-only /mcp/retrieve and /mcp/action-queue endpoints (ADR-0027)."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import httpx
import pytest

from rag_service.api.server import app
from rag_service.domains.roadmap.retrieval.ingestion import KnowledgeDocument
from rag_service.domains.roadmap.techstack_radar import GithubRadarFetchResult


@pytest.mark.asyncio
async def test_mcp_retrieve_blocks_visitor_and_returns_passages_for_owner(
    owner_headers, visitor_headers
) -> None:
    sample_doc = KnowledgeDocument(
        id="lesson-rag-1",
        doc_type="item",
        title="Hybrid Vector Retrieval",
        topic_slug="ai-architecture",
        topic_title="AI Architecture",
        item_slug="hybrid-vector-retrieval",
        section="Retrieval",
        description="Combine BM25 and dense vectors",
        content_text="Full body text",
        searchable_text="Hybrid Vector Retrieval",
        passages=[
            {
                "heading": "RRF Fusion",
                "anchor": "rrf-fusion",
                "text": "Reciprocal Rank Fusion merges sparse and dense hits.",
            }
        ],
    )

    with (
        patch(
            "rag_service.domains.roadmap.mcp_bridge.rag_engine.search_live_knowledge",
            new=AsyncMock(return_value=[(sample_doc, 0.91234)]),
        ),
        patch(
            "rag_service.domains.roadmap.mcp_bridge.rag_engine.index_status",
            return_value={"synced": True},
        ),
    ):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            unauth = await client.post("/mcp/retrieve", json={"query": "RRF"})
            assert unauth.status_code == 401

            visitor = await client.post(
                "/mcp/retrieve", headers=visitor_headers, json={"query": "RRF"}
            )
            assert visitor.status_code == 403

            owner = await client.post(
                "/mcp/retrieve",
                headers=owner_headers,
                json={"query": "RRF", "topic_slug": "ai-architecture", "limit": 5},
            )
            assert owner.status_code == 200
            data = owner.json()
            assert data["index_ready"] is True
            assert len(data["items"]) == 1
            item = data["items"][0]
            assert item["lesson_id"] == "lesson-rag-1"
            assert item["href"] == "/ai-architecture/hybrid-vector-retrieval#rrf-fusion"
            assert item["passages"][0]["anchor"] == "rrf-fusion"


@pytest.mark.asyncio
async def test_mcp_action_queue_aggregates_digest_signals_and_radar(
    owner_headers, visitor_headers, mock_adapter
) -> None:
    mock_adapter.list_topics.return_value = [{"id": "t1", "slug": "ai", "title": "AI"}]
    mock_adapter.get_topic.return_value = {
        "id": "t1",
        "slug": "ai",
        "title": "AI",
        "items": [
            {
                "id": "k-due",
                "slug": "rag-basics",
                "title": "RAG Basics",
                "status": "known",
                "reviewIntervalDays": 3,
                "nextReviewAt": "2026-12-01T00:00:00Z",
            },
            {
                "id": "l-open",
                "slug": "chunking",
                "title": "Chunking Strategies",
                "status": "learning",
                "statusUpdatedAt": "2026-11-01T00:00:00Z",
            },
            {"id": "t-later", "slug": "agents", "title": "Agent Loops", "status": "target"},
            {"id": "t-prereq", "slug": "embeddings", "title": "Embeddings 101", "status": "target"},
        ],
    }

    fake_gh = GithubRadarFetchResult(
        ok=True,
        account_login="cris",
        repos=("cris/app",),
        detected_tech=("Embeddings", "LangGraph"),
    )

    with (
        patch(
            "rag_service.domains.roadmap.mcp_bridge._fetch_nextjs_signals",
            new=AsyncMock(return_value=([], ["t-prereq"], 4)),
        ),
        patch(
            "rag_service.domains.roadmap.mcp_bridge.fetch_github_radar_scan",
            new=AsyncMock(return_value=fake_gh),
        ),
        patch(
            "rag_service.domains.roadmap.mcp_bridge.collect_memory_techstack",
            new=AsyncMock(return_value=[]),
        ),
    ):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            visitor = await client.post(
                "/mcp/action-queue", headers=visitor_headers, json={"scope": "all"}
            )
            assert visitor.status_code == 403

            owner = await client.post(
                "/mcp/action-queue", headers=owner_headers, json={"scope": "all", "limit": 10}
            )
            assert owner.status_code == 200
            payload = owner.json()
            assert [it["lesson_id"] for it in payload["due_reviews"]] == ["k-due"]
            assert [it["lesson_id"] for it in payload["stale_learning"]] == ["l-open"]
            # Prerequisite lesson 't-prereq' ranks before 't-later'
            assert [it["lesson_id"] for it in payload["next_targets"]] == ["t-prereq", "t-later"]
            assert payload["pending_news_count"] == 4
            assert payload["radar"]["missing_gaps"] == ["LangGraph"]
