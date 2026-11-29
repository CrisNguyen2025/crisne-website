from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from rag_service.api.schemas import SuggestNewsGroupItemInput
from rag_service.domains.roadmap.linking_advisor import suggest_news_groups


class _FakeResponse:
    def __init__(self, content: str):
        self.content = content


class _FakeLlm:
    def __init__(self, payload: str):
        self._payload = payload

    async def ainvoke(self, _prompt: str) -> _FakeResponse:
        return _FakeResponse(self._payload)


def _fake_engine():
    return SimpleNamespace(
        documents=[
            SimpleNamespace(doc_type="topic", topic_slug="ai-agent", title="AI Agent"),
            SimpleNamespace(
                doc_type="item",
                topic_slug="ai-agent",
                topic_title="AI Agent",
                section="Nền tảng",
            ),
        ]
    )


@pytest.mark.asyncio
async def test_suggest_news_groups_parses_new_section_and_new_topic():
    payload = json.dumps(
        [
            {
                "news_item_id": "n-1",
                "kind": "new_section",
                "topic_slug": "ai-agent",
                "topic_title": "AI Agent",
                "section": "MCP & Tool Use",
            },
            {
                "news_item_id": "n-2",
                "kind": "new_topic",
                "topic_slug": "",
                "topic_title": "Mobile UX",
                "section": "Thumb Zone",
            },
            {
                "news_item_id": "n-2b",
                "kind": "new_topic",
                "topic_slug": "",
                "topic_title": "Mobile UX",
                "section": "Thumb Zone",
            },
            {
                "news_item_id": "n-odd",
                "kind": "new_topic",
                "topic_slug": "",
                "topic_title": "Random One Off",
                "section": "",
            },
        ]
    )
    items = [
        {"news_item_id": "n-1", "title": "MCP Server Patterns", "tldr": "", "tags": ["mcp"]},
        {"news_item_id": "n-2", "title": "50/50 Bottom Bar", "tldr": "", "tags": ["mobile"]},
        {"news_item_id": "n-2b", "title": "Thumb Zone Metrics", "tldr": "", "tags": ["mobile"]},
        {"news_item_id": "n-odd", "title": "Random One Off", "tldr": "", "tags": ["misc"]},
    ]
    groups = await suggest_news_groups(items, llm=_FakeLlm(payload), engine=_fake_engine())

    assert groups["n-1"]["kind"] == "new_section"
    assert groups["n-1"]["topic_slug"] == "ai-agent"
    assert groups["n-1"]["section"] == "MCP & Tool Use"
    assert groups["n-2"]["kind"] == "new_topic"
    assert groups["n-2"]["topic_title"] == "Mobile UX"
    assert groups["n-2b"]["topic_title"] == "Mobile UX"
    assert "n-odd" not in groups


@pytest.mark.asyncio
async def test_suggest_news_groups_falls_back_to_tags_on_invalid_llm_output():
    items = [
        SuggestNewsGroupItemInput(news_item_id="n-3", title="Eval Harness", tldr="", tags=["ai-evals"]),
        SuggestNewsGroupItemInput(news_item_id="n-4", title="LLM Judge", tldr="", tags=["ai-evals"]),
        SuggestNewsGroupItemInput(news_item_id="n-solo", title="One Off", tldr="", tags=["misc"]),
    ]
    groups = await suggest_news_groups(items, llm=_FakeLlm("not json"), engine=_fake_engine())
    assert groups["n-3"]["kind"] == "new_topic"
    assert groups["n-3"]["topic_title"] == "Ai Evals"
    assert groups["n-4"]["topic_title"] == "Ai Evals"
    assert "n-solo" not in groups
