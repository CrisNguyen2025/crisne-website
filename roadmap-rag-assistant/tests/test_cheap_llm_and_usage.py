"""Tests for UsageCallback, internal_trace_scope, real_model_name, and openai_compatible builder."""

from __future__ import annotations

import asyncio
from uuid import uuid4

from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, LLMResult
from pydantic import BaseModel

from rag_service import observability
from rag_service.config import settings
from rag_service.context_usage import context_window
from rag_service.domains.roadmap import agent as agent_mod
from rag_service.llm_keys import KeyRotatingLLM, invoke_structured


class _DummyObs:
    def __init__(self, name: str, as_type: str = "span", **kwargs):
        self.name = name
        self.as_type = as_type
        self.kwargs = kwargs
        self.updates: dict = {}
        self.ended = False
        self.children: list[_DummyObs] = []

    def start_observation(self, name: str, as_type: str = "span", **kwargs):
        child = _DummyObs(name, as_type=as_type, **kwargs)
        self.children.append(child)
        return child

    def update(self, **kwargs):
        self.updates.update(kwargs)

    def end(self):
        self.ended = True


class _DummyLangfuse:
    def __init__(self):
        self.roots: list[_DummyObs] = []

    def start_observation(self, name: str, as_type: str = "span", **kwargs):
        obs = _DummyObs(name, as_type=as_type, **kwargs)
        self.roots.append(obs)
        return obs


def _make_llm_result(model_name: str = "qwen3.7-flash", input_tok: int = 120, output_tok: int = 30, cache_read: int = 0) -> LLMResult:
    usage_meta: dict = {
        "input_tokens": input_tok,
        "output_tokens": output_tok,
        "total_tokens": input_tok + output_tok,
    }
    if cache_read:
        usage_meta["input_token_details"] = {"cache_read": cache_read}
    msg = AIMessage(
        content="ok",
        response_metadata={"model_name": model_name},
        usage_metadata=usage_meta,
    )
    return LLMResult(generations=[[ChatGeneration(message=msg)]])


def test_usage_callback_records_generation_under_turn_and_skips_tagged(monkeypatch):
    fake_lf = _DummyLangfuse()
    monkeypatch.setattr(observability, "get_langfuse", lambda: fake_lf)

    cb = observability.UsageCallback()

    # Outside any trace -> graceful no-op
    rid0 = uuid4()
    cb.on_chat_model_start({"name": "ChatOpenAI"}, [[]], run_id=rid0)
    cb.on_llm_end(_make_llm_result(), run_id=rid0)
    assert fake_lf.roots == []

    async def _run():
        async def _events():
            # 1. Untraced helper LLM call (e.g. router / grounding) -> recorded by callback
            rid1 = uuid4()
            cb.on_chat_model_start({"name": "router-llm"}, [[]], run_id=rid1, name="router-llm")
            cb.on_llm_end(_make_llm_result("qwen3.7-flash", input_tok=100, output_tok=15, cache_read=40), run_id=rid1)

            # 2. Manually traced call carrying USAGE_TRACED_TAG -> skipped by callback
            rid2 = uuid4()
            cb.on_chat_model_start(
                {"name": "answer"},
                [[]],
                run_id=rid2,
                tags=[observability.USAGE_TRACED_TAG],
            )
            cb.on_llm_end(
                _make_llm_result("qwen3.7-flash", input_tok=50, output_tok=10),
                run_id=rid2,
                tags=[observability.USAGE_TRACED_TAG],
            )
            yield {"type": "token", "delta": "hi"}

        return [ev async for ev in observability.traced_turn(_events(), message="hello", session_id="s1")]

    asyncio.run(_run())
    assert len(fake_lf.roots) == 1
    root = fake_lf.roots[0]
    gen_children = [c for c in root.children if c.as_type == "generation"]
    assert len(gen_children) == 1
    assert gen_children[0].name == "router-llm"
    assert gen_children[0].kwargs.get("model") == "qwen3.7-flash"
    assert gen_children[0].updates["usage_details"] == {
        "input": 60,
        "output": 15,
        "cache_read_input_tokens": 40,
    }


def test_internal_trace_scope_captures_usage_callback(monkeypatch):
    fake_lf = _DummyLangfuse()
    monkeypatch.setattr(observability, "get_langfuse", lambda: fake_lf)
    cb = observability.UsageCallback()

    async def _run():
        async with observability.internal_trace_scope("suggest-news-groups", input={"item_count": 3}):
            rid = uuid4()
            cb.on_chat_model_start({"name": "ChatOpenAI"}, [[]], run_id=rid, name="group-llm")
            cb.on_llm_end(_make_llm_result("deepseek-chat", input_tok=80, output_tok=25), run_id=rid)

    asyncio.run(_run())
    assert len(fake_lf.roots) == 1
    span = fake_lf.roots[0]
    assert span.ended is True
    assert len(span.children) == 1
    assert span.children[0].kwargs.get("model") == "deepseek-chat"
    assert span.children[0].updates["usage_details"] == {"input": 80, "output": 25, "total": 105}


def test_build_openai_compat_single_and_rotating_keys(monkeypatch):
    monkeypatch.setattr(settings, "openai_compat_base_url", "")
    monkeypatch.setattr(settings, "openai_compat_api_key", "")
    monkeypatch.setattr(settings, "openai_compat_api_keys", "")
    monkeypatch.delenv("OPENAI_COMPAT_BASE_URL", raising=False)
    monkeypatch.delenv("OPENAI_COMPAT_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_COMPAT_API_KEYS", raising=False)

    assert agent_mod._build_openai_compat("qwen3.7-flash") is None

    monkeypatch.setattr(settings, "openai_compat_base_url", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1")
    monkeypatch.setattr(settings, "openai_compat_api_key", "sk-test-1")
    single = agent_mod._build_openai_compat("qwen3.7-flash")
    assert single is not None
    assert getattr(single, "model_name", None) == "qwen3.7-flash"

    monkeypatch.setattr(settings, "openai_compat_api_keys", "sk-test-1,sk-test-2")
    rotating = agent_mod._build_openai_compat("deepseek-chat")
    assert isinstance(rotating, KeyRotatingLLM)
    assert rotating.key_count == 2
    assert context_window("qwen3.7-flash") == 131_072


class _MiniOut(BaseModel):
    label: str


def test_invoke_structured_falls_back_to_function_calling():
    calls: list[str] = []

    class _FakeStructured:
        def __init__(self, method: str):
            self._method = method

        async def ainvoke(self, _payload):
            calls.append(self._method)
            if self._method == "default":
                raise ValueError("response_format json_schema is not supported for this model")
            return _MiniOut(label="ok")

    class _FakeLlm:
        def with_structured_output(self, _schema, method: str = "default"):
            return _FakeStructured(method)

    out = asyncio.run(invoke_structured(_FakeLlm(), _MiniOut, "classify"))
    assert out == _MiniOut(label="ok")
    assert calls == ["default", "function_calling"]
