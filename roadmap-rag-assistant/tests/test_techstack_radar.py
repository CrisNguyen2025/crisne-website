"""Tests for Phase 5 Techstack Radar (/radar, ADR-0026)."""

from __future__ import annotations

import json
from unittest.mock import AsyncMock
import uuid

import httpx
import pytest

from rag_service.api.server import app
from rag_service.auth import OWNER_ONLY_MESSAGE
from rag_service.domains.roadmap import slash_commands as slash_mod
from rag_service.domains.roadmap.techstack_radar import (
    GithubRadarFetchResult,
    analyze_techstack_radar,
    format_techstack_radar_reply,
)


def _parse_sse_done(text: str) -> dict:
    for block in reversed([b.strip() for b in text.split("\n\n") if b.strip()]):
        lines = block.splitlines()
        if any(line == "event: done" for line in lines):
            for line in lines:
                if line.startswith("data: "):
                    return json.loads(line[6:])
    raise AssertionError(f"No done event in SSE:\n{text}")


def test_analyze_techstack_radar_classifies_known_learning_and_missing_gaps() -> None:
    roadmap_items = [
        {"id": "1", "title": "Next.js App Router", "section": "Frontend", "topic_title": "Web", "status": "known"},
        {"id": "2", "title": "LangGraph Orchestration", "section": "Agents", "topic_title": "AI", "status": "learning"},
    ]
    analysis = analyze_techstack_radar(
        ["Next.js", "LangGraph / LangChain", "Playwright", "Cloudflare R2 / S3"],
        roadmap_items,
        source_summary="GitHub @cris (2 repo)",
    )
    assert analysis.known_tech == ("Next.js",)
    assert analysis.in_progress_tech == ("LangGraph / LangChain",)
    assert analysis.missing_gaps == ("Playwright", "Cloudflare R2 / S3")

    reply, suggestions = format_techstack_radar_reply(analysis)
    assert "Playwright" in reply
    assert any(s["prompt"] == "/draft Bài học Playwright" for s in suggestions)


@pytest.mark.asyncio
async def test_slash_radar_blocks_visitor_and_streams_draft_suggestions_for_owner(
    owner_headers, visitor_headers, mock_adapter, monkeypatch
) -> None:
    mock_adapter.list_topics.return_value = [{"id": "t1", "slug": "web", "title": "Web"}]
    mock_adapter.get_topic.return_value = {
        "id": "t1",
        "slug": "web",
        "title": "Web",
        "items": [{"id": "i1", "title": "Next.js Caching", "status": "known"}],
    }
    monkeypatch.setattr(
        slash_mod,
        "fetch_github_radar_scan",
        AsyncMock(
            return_value=GithubRadarFetchResult(
                ok=True,
                account_login="cris",
                repos=("cris/cgent",),
                detected_tech=("Next.js", "Turso / libSQL"),
            )
        ),
    )
    monkeypatch.setattr(slash_mod, "collect_memory_techstack", AsyncMock(return_value=["Pydantic"]))

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        v_res = await client.post(
            "/chat/stream",
            headers=visitor_headers,
            json={"message": "/radar", "thread_id": f"visitor:{uuid.uuid4()}"},
        )
        assert OWNER_ONLY_MESSAGE in v_res.text

        o_res = await client.post(
            "/chat/stream",
            headers=owner_headers,
            json={"message": "/radar", "thread_id": f"owner:{uuid.uuid4()}"},
        )
        done = _parse_sse_done(o_res.text)
        assert "Turso / libSQL" in done["message"]
        assert "Pydantic" in done["message"]
        prompts = [s["prompt"] for s in done.get("suggestions", [])]
        assert "/draft Bài học Turso / libSQL" in prompts
        mock_adapter.create_item.assert_not_called()
