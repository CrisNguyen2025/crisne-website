"""Tests for Phase 5 FSRS-lite review scheduling, prerequisite ordering, and /digest (ADR-0025)."""

from __future__ import annotations

from datetime import UTC, datetime
import json
import uuid

import httpx
import pytest

from rag_service.api.server import app
from rag_service.auth import OWNER_ONLY_MESSAGE
from rag_service.domains.roadmap.lesson_status import (
    compute_fsrs_next_review,
    filter_and_sort_next_lessons,
    filter_and_sort_review_lessons,
    format_digest_reply,
    split_due_and_upcoming_reviews,
)


def _parse_sse_done(text: str) -> dict:
    for block in reversed([b.strip() for b in text.split("\n\n") if b.strip()]):
        lines = block.splitlines()
        if any(line == "event: done" for line in lines):
            for line in lines:
                if line.startswith("data: "):
                    return json.loads(line[6:])
    raise AssertionError(f"No done event in SSE:\n{text}")


def test_compute_fsrs_next_review_progression() -> None:
    now = datetime(2026, 12, 6, 12, 0, tzinfo=UTC)
    first = compute_fsrs_next_review(None, None, pass_ratio=1.0, now=now)
    assert first["reviewIntervalDays"] == 3.0
    assert first["easeScore"] == 2.6
    assert first["nextReviewAt"] == "2026-12-09T12:00:00Z"

    second = compute_fsrs_next_review(
        first["reviewIntervalDays"],
        first["easeScore"],
        pass_ratio=1.0,
        now=now,
    )
    assert second["reviewIntervalDays"] > first["reviewIntervalDays"]
    assert second["easeScore"] == 2.7

    lapse = compute_fsrs_next_review(
        second["reviewIntervalDays"],
        second["easeScore"],
        pass_ratio=0.33,
        now=now,
    )
    assert lapse["reviewIntervalDays"] == 1.0
    assert lapse["easeScore"] == 2.5


def test_filter_and_sort_review_prioritizes_overdue_before_future() -> None:
    now_iso = "2026-12-06T12:00:00Z"
    items = [
        {"id": "future", "title": "Future Lesson", "status": "known", "nextReviewAt": "2026-12-20T00:00:00Z"},
        {"id": "unsched", "title": "Unscheduled", "status": "known"},
        {"id": "overdue-2", "title": "Overdue Newer", "status": "known", "nextReviewAt": "2026-12-05T00:00:00Z"},
        {"id": "overdue-1", "title": "Overdue Older", "status": "known", "nextReviewAt": "2026-12-01T00:00:00Z"},
    ]
    ordered = filter_and_sort_review_lessons(items, now_iso=now_iso)
    assert [i["id"] for i in ordered] == ["overdue-1", "overdue-2", "unsched", "future"]

    due, upcoming = split_due_and_upcoming_reviews(items, now_iso=now_iso)
    assert [i["id"] for i in due] == ["overdue-1", "overdue-2", "unsched"]
    assert [i["id"] for i in upcoming] == ["future"]


def test_prerequisite_targets_surface_first_and_digest_formats_summary() -> None:
    items = [
        {"id": "t-adv", "title": "Advanced Agents", "status": "target", "topic_title": "AI"},
        {"id": "t-pre", "title": "Prompt Foundations", "status": "target", "topic_title": "AI"},
        {"id": "l-1", "title": "Hybrid Search", "status": "learning", "topic_title": "AI"},
        {
            "id": "k-due",
            "title": "Vector Embeddings",
            "status": "known",
            "reviewIntervalDays": 3,
            "nextReviewAt": "2026-12-01T00:00:00Z",
            "topic_title": "AI",
        },
    ]
    learning, target = filter_and_sort_next_lessons(items, prerequisite_ids=["t-pre"])
    assert [i["id"] for i in learning] == ["l-1"]
    assert [i["id"] for i in target] == ["t-pre", "t-adv"]

    digest = format_digest_reply(items, now_iso="2026-12-06T12:00:00Z")
    assert "/digest" in digest
    assert "Vector Embeddings" in digest
    assert "Hybrid Search" in digest


@pytest.mark.asyncio
async def test_slash_digest_enforces_owner_only_and_returns_digest(
    owner_headers, visitor_headers, mock_adapter
) -> None:
    mock_adapter.list_topics.return_value = [{"id": "t1", "slug": "ai", "title": "AI"}]
    mock_adapter.get_topic.return_value = {
        "id": "t1",
        "slug": "ai",
        "title": "AI",
        "items": [
            {
                "id": "k1",
                "title": "Hybrid RAG",
                "status": "known",
                "reviewIntervalDays": 3,
                "nextReviewAt": "2026-12-01T00:00:00Z",
            },
            {"id": "l1", "title": "Reranking", "status": "learning"},
        ],
    }

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        v_res = await client.post(
            "/chat/stream",
            headers=visitor_headers,
            json={"message": "/digest", "thread_id": f"visitor:{uuid.uuid4()}"},
        )
        assert OWNER_ONLY_MESSAGE in v_res.text

        o_res = await client.post(
            "/chat/stream",
            headers=owner_headers,
            json={"message": "/digest", "thread_id": f"owner:{uuid.uuid4()}"},
        )
        done = _parse_sse_done(o_res.text)
        assert "Hybrid RAG" in done["message"]
        assert "Reranking" in done["message"]
