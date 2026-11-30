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


@pytest.mark.asyncio
async def test_suggest_news_groups_skips_content_type_tags_and_drops_reference_only() -> None:
    items = [
        SuggestNewsGroupItemInput(
            news_item_id="n-1",
            title="New Prompt Caching Strategy",
            tldr="Cache prefix tokens",
            tags=["tin-moi", "tech", "ai-agent"],
        ),
        SuggestNewsGroupItemInput(
            news_item_id="n-2",
            title="Weekend coffee recipe",
            tldr="Just a lifestyle post",
            tags=["tin-moi", "news"],
        ),
    ]
    # Fallback skips "tin-moi" and matches "ai-agent" topic slug
    fallback_groups = await suggest_news_groups(items, llm=None, engine=_fake_engine())
    assert fallback_groups["n-1"]["kind"] == "new_section"
    assert fallback_groups["n-1"]["topic_slug"] == "ai-agent"
    assert "n-2" not in fallback_groups

    # LLM classifying item as reference_only drops it cleanly
    llm_payload = json.dumps(
        [
            {
                "news_item_id": "n-1",
                "kind": "new_section",
                "topic_slug": "ai-agent",
                "topic_title": "AI Agent",
                "section": "Prompt Caching",
            },
            {
                "news_item_id": "n-2",
                "kind": "reference_only",
                "topic_slug": "",
                "topic_title": "",
                "section": "",
            },
        ]
    )
    llm_groups = await suggest_news_groups(items, llm=_FakeLlm(llm_payload), engine=_fake_engine())
    assert llm_groups["n-1"]["section"] == "Prompt Caching"
    assert "n-2" not in llm_groups


@pytest.mark.asyncio
async def test_catalog_reads_from_real_hybrid_rag_engine_vector_store_and_endpoint_serializes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx
    from rag_service.api.server import app
    from rag_service.config import settings
    from rag_service.domains.roadmap.linking_advisor import _collect_live_topic_catalog
    from rag_service.domains.roadmap.retrieval.engine import HybridRagEngine
    from rag_service.domains.roadmap.retrieval.ingestion import KnowledgeDocument

    engine = HybridRagEngine()
    engine._vector_store._docs_map = {
        "t-1": KnowledgeDocument(
            id="t-1",
            doc_type="topic",
            title="AI Agent",
            topic_slug="ai-agent",
            topic_title="AI Agent",
            description="Agents and MCP",
            searchable_text="AI Agent",
        ),
        "i-1": KnowledgeDocument(
            id="i-1",
            doc_type="item",
            title="Tool Calling",
            topic_slug="ai-agent",
            topic_title="AI Agent",
            section="MCP & Tools",
            searchable_text="Tool Calling",
        ),
        "i-1::0": KnowledgeDocument(
            id="i-1::0",
            doc_type="chunk",
            title="Tool Calling",
            topic_slug="ai-agent",
            topic_title="AI Agent",
            parent_id="i-1",
            searchable_text="chunk text",
        ),
    }
    engine._is_synced = True
    engine._change_generation = 0
    engine._indexed_generation = 0

    catalog = _collect_live_topic_catalog(engine)
    assert len(catalog) == 1
    assert catalog[0]["slug"] == "ai-agent"
    assert catalog[0]["sections"] == ["MCP & Tools"]
    assert catalog[0]["sample_lessons"] == ["Tool Calling"]

    monkeypatch.setattr("rag_service.domains.roadmap.linking_advisor.rag_engine", engine)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")
    monkeypatch.setattr(
        "rag_service.api.routes._get_agent",
        lambda: SimpleNamespace(router_llm=None, llm=None),
    )
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.post(
            "/internal/suggest-news-groups",
            headers={"x-internal-key": "test-internal-key"},
            json={
                "items": [
                    {
                        "news_item_id": "n-1",
                        "title": "MCP Server Auth",
                        "tldr": "OAuth for MCP",
                        "tags": ["tin-moi", "ai-agent"],
                    }
                ]
            },
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["groups_by_item_id"]["n-1"]["kind"] == "new_section"
        assert data["groups_by_item_id"]["n-1"]["topic_slug"] == "ai-agent"
