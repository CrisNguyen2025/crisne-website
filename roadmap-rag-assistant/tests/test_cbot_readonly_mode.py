"""Read-only RAG mode guarantees (Agent CQRS / ADR-0031)."""

from __future__ import annotations

import types
import uuid

import httpx
import pytest

import rag_service.api.routes as routes_mod
from rag_service.api.server import app
from rag_service.config import Settings, settings
from rag_service.core.memory import owner_memory_store
from rag_service.domains.roadmap.observations import synthesize_owner_observations
from rag_service.domains.roadmap.router.grounding import READONLY_WRITE_REDIRECT_REPLY
from rag_service.domains.roadmap.router.schemas import (
    ActionType,
    EntityLevel,
    SingleEntity,
    StructuredRoadmapAction,
)
from rag_service.state.session_store import session_store


class _CountingLlm:
    def __init__(self) -> None:
        self.calls: list[str] = []

    async def ainvoke(self, prompt, *args, **kwargs):
        self.calls.append(str(prompt))
        raise AssertionError("Readonly path invoked LLM unexpectedly")

    async def astream(self, prompt, *args, **kwargs):
        self.calls.append(str(prompt))
        raise AssertionError("Readonly path streamed LLM unexpectedly")
        yield


@pytest.fixture(autouse=True)
def enforce_cbot_readonly_mode(monkeypatch):
    monkeypatch.setattr(settings, "cbot_readonly_mode", True)


def _client(headers: dict[str, str] | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers=headers or {},
    )


def _inject_counting_llm(monkeypatch) -> _CountingLlm:
    llm = _CountingLlm()
    agent = routes_mod._get_agent()
    monkeypatch.setattr(agent, "llm", llm)
    monkeypatch.setattr(agent, "router_llm", llm)
    return llm


def test_settings_default_cbot_readonly_mode_is_true():
    fresh = Settings(_env_file=None)
    assert fresh.cbot_readonly_mode is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("message", "context"),
    [
        ("tạo topic Redis Caching", None),
        ("xóa topic test-topic", None),
        ("thêm bài Hybrid Search vào topic test-topic", None),
        ("đổi tên section New Section thành Retrieval", {"roadmapSlug": "test-topic"}),
        ("đổi tên bài Existing Lesson thành Renamed Lesson", {"roadmapSlug": "test-topic"}),
        ("bài Existing Lesson viết thêm phần Trade-off", {"roadmapSlug": "test-topic"}),
        ("thêm các bài sau:\n1. Bài A\n2. Bài B\n3. Bài C", {"roadmapSlug": "test-topic"}),
        ("/draft Bài viết mới về MCP", None),
        ("/remember luôn ưu tiên pgvector", None),
        ("ghi nhớ luôn ưu tiên pgvector", None),
        ("quên ghi nhớ cũ", None),
    ],
)
async def test_readonly_blocks_chat_and_slash_writes_with_zero_llm_calls(
    mock_adapter, owner_headers, monkeypatch, message, context
):
    llm = _inject_counting_llm(monkeypatch)
    tid = f"ro-write-{uuid.uuid4()}"
    payload: dict = {"message": message, "thread_id": tid}
    if context is not None:
        payload["context"] = context

    async with _client(owner_headers) as client:
        resp = await client.post("/chat/stream", json=payload)

    assert resp.status_code == 200
    assert "cgent" in resp.text or "chỉ đọc" in resp.text
    assert "event: action_preview" not in resp.text
    assert llm.calls == []
    mock_adapter.create_topic.assert_not_called()
    mock_adapter.delete_topic.assert_not_called()
    mock_adapter.create_item.assert_not_called()
    mock_adapter.update_item.assert_not_called()
    mock_adapter.update_section.assert_not_called()
    assert await owner_memory_store.list_pending() == []


@pytest.mark.asyncio
async def test_readonly_preserves_read_commands_and_status_checkin_confirm(
    mock_adapter, owner_headers, monkeypatch
):
    llm = _inject_counting_llm(monkeypatch)
    tid = f"ro-read-{uuid.uuid4()}"

    async with _client(owner_headers) as client:
        topics_resp = await client.post("/chat/stream", json={"message": "/topics", "thread_id": tid})
        mem_resp = await client.post("/chat/stream", json={"message": "xem bộ nhớ", "thread_id": tid})

        ctx_status = session_store.get_or_create(f"ro-status-{uuid.uuid4()}")
        ctx_status.pending_status_change = {
            "item_id": "item-id-1",
            "item_title": "Existing Lesson",
            "topic_slug": "test-topic",
            "old_status": "learning",
            "new_status": "known",
        }
        ok_status = await client.post(
            "/chat/confirm",
            json={"thread_id": ctx_status.session_id, "action_id": ctx_status.session_id},
        )

        ctx_cud = session_store.get_or_create(f"ro-cud-{uuid.uuid4()}")
        ctx_cud.pending_confirmation = StructuredRoadmapAction(
            action=ActionType.CREATE,
            entity_level=EntityLevel.TOPIC,
            entities=[SingleEntity(title="Should Not Create")],
        )
        blocked_cud = await client.post(
            "/chat/confirm",
            json={"thread_id": ctx_cud.session_id, "action_id": ctx_cud.session_id},
        )

    assert topics_resp.status_code == 200
    assert "Test Topic" in topics_resp.text
    assert mem_resp.status_code == 200
    assert "Bộ nhớ" in mem_resp.text or "chưa có" in mem_resp.text

    assert ok_status.status_code == 200
    assert ok_status.json()["success"] is True
    mock_adapter.update_item.assert_awaited_once_with("item-id-1", status="known")

    assert blocked_cud.status_code == 200
    assert blocked_cud.json()["success"] is False
    assert blocked_cud.json()["message"] == READONLY_WRITE_REDIRECT_REPLY
    mock_adapter.create_topic.assert_not_called()
    assert llm.calls == []


@pytest.mark.asyncio
async def test_readonly_disables_internal_draft_and_forces_zero_llm_on_match_and_groups(
    owner_headers, monkeypatch
):
    llm = _inject_counting_llm(monkeypatch)
    sample_items = [
        {
            "news_item_id": "n-1",
            "title": "Next.js proxy.ts guide",
            "tldr": "middleware.ts becomes proxy.ts",
            "takeaways": ["Next.js 16 moves middleware to proxy.ts"],
            "tags": ["nextjs"],
        }
    ]

    async with _client(owner_headers) as client:
        draft_resp = await client.post(
            "/internal/draft-news-lesson",
            json={
                "mode": "append_to_lesson",
                "topic": "Next.js",
                "section": "Routing",
                "lesson_title": "Proxy Convention",
                "lesson_content": "<h2>Tổng quan</h2><p>Cũ.</p>",
                "statements": [{"id": "S1", "text": "proxy.ts replaces middleware.ts"}],
            },
        )
        group_resp = await client.post("/internal/suggest-news-groups", json={"items": sample_items})
        match_resp = await client.post("/internal/match-lessons-batch", json={"items": sample_items, "limit": 3})

    assert draft_resp.status_code == 200
    assert draft_resp.json() == {"sections": [], "skipped": [], "trace_id": None}
    assert group_resp.status_code == 200
    assert match_resp.status_code == 200
    assert llm.calls == []


@pytest.mark.asyncio
async def test_readonly_skips_background_memory_extraction_and_observation_llm(
    owner_headers, monkeypatch
):
    llm = _CountingLlm()
    fake_agent = types.SimpleNamespace(llm=llm, router_llm=llm)
    routes_mod._DEBOUNCE_TASKS.clear()

    routes_mod._maybe_schedule_memory_extraction(
        fake_agent,
        "tôi hay quên cache invalidation khi dùng Next.js",
        "Lưu ý dùng revalidateTag đúng tag.",
        f"ro-mem-{uuid.uuid4()}",
        {"roadmapSlug": "nextjs"},
    )
    assert routes_mod._DEBOUNCE_TASKS == {}

    obs_result = await synthesize_owner_observations(llm=llm, store=owner_memory_store, force=True)
    assert obs_result["ok"] is True
    assert obs_result["skipped"] == "readonly_mode"
    assert obs_result["createdCount"] == 0

    async with _client(owner_headers) as client:
        refresh_resp = await client.post("/memories/observations/refresh")
    assert refresh_resp.status_code == 200
    assert refresh_resp.json()["skipped"] == "readonly_mode"
    assert llm.calls == []
