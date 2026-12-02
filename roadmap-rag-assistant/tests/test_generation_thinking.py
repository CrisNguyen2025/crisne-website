"""Reasoning streamed by a reasoning model while it answers: `thinking` events, owner only, never in the answer."""

from __future__ import annotations

import asyncio
import uuid

import pytest
from langchain_core.messages import AIMessageChunk

from rag_service.api.routes import _dispatch_fallback_event, _SseTurnState
from rag_service.auth import set_actor
from rag_service.core.augmentation.context import GenerationRequest
from rag_service.domains.roadmap.pipeline import generation_pipeline


class ReasoningLLM:
    """Streams reasoning first (as Groq gpt-oss does, in additional_kwargs), then the answer."""

    async def astream(self, prompt):
        for piece in ("Người dùng chào. ", "Đáp ngắn."):
            yield AIMessageChunk(content="", additional_kwargs={"reasoning_content": piece})
        for word in ("Chào", "bạn!"):
            yield AIMessageChunk(content=word + " ")


@pytest.fixture(autouse=True)
def _reset_actor():
    yield
    set_actor("visitor")


def _run(actor: str) -> list[dict]:
    set_actor(actor)

    async def run():
        req = GenerationRequest(mode="chitchat", query="xin chào", thread_id=f"t-{uuid.uuid4()}")
        return [ev async for ev in generation_pipeline.astream(ReasoningLLM(), req)]

    return asyncio.run(run())


def _text(events: list[dict]) -> str:
    return "".join(e["delta"] for e in events if e["type"] == "token")


def test_owner_gets_reasoning_as_thinking_events_inside_the_generation_step():
    events = _run("owner")
    kinds = [e["type"] for e in events]
    thinking = [e["delta"] for e in events if e["type"] == "thinking"]
    assert thinking == ["Người dùng chào. ", "Đáp ngắn."]
    assert kinds.index("thinking") > kinds.index("step")  # after the generation step started
    assert _text(events) == "Chào bạn! "  # reasoning never leaks into the answer


def test_visitor_never_gets_reasoning():
    events = _run("visitor")
    assert not [e for e in events if e["type"] == "thinking"]
    assert _text(events) == "Chào bạn! "


def test_thinking_event_is_sent_as_sse_thinking():
    line = _dispatch_fallback_event({"type": "thinking", "delta": "nghĩ"}, _SseTurnState())
    assert line == 'event: thinking\ndata: {"delta": "nghĩ"}\n\n'
