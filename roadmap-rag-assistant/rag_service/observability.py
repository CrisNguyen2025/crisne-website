"""Langfuse tracing for the Roadmap Assistant.

One trace per chat turn: an `agent` root observation with child steps
(router, retriever, generation, tools). Everything here is fail-open: when the
LANGFUSE_* keys or the SDK are missing, or Langfuse errors, the agent runs
exactly as before and nothing is traced.

Spans are created with explicit parents (never "current span" context managers)
because the agent is an async generator: context managers held across `yield`
break OpenTelemetry context detach when the stream is cancelled.
"""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager, suppress
import os
from contextvars import ContextVar
from typing import Any, AsyncGenerator, AsyncIterator, Optional
from uuid import UUID

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.outputs import LLMResult

TRACE_NAME = "roadmap-assistant"
# Also a trace tag, so Langfuse can filter this assistant's traces
TRACE_TAGS = [TRACE_NAME]
USAGE_TRACED_TAG = "usage-traced"

_client: Any = None
_client_ready = False
_warned_missing_keys = False


class TurnTrace:
    """Root observation of one chat turn plus the session id its children inherit."""

    def __init__(self, root: Any, session_id: str) -> None:
        self.root = root
        self.session_id = session_id
        # Turn-level signals merged into the root metadata (filterable in Langfuse).
        self.flags: dict[str, Any] = {}

    def child(self, name: str, as_type: str = "span", **kwargs: Any) -> Any:
        """Start a child observation; returns None if Langfuse fails."""
        try:
            from langfuse import propagate_attributes

            with propagate_attributes(session_id=self.session_id, trace_name=TRACE_NAME, tags=TRACE_TAGS):
                return self.root.start_observation(name=name, as_type=as_type, **kwargs)
        except Exception as exc:
            print(f"[Langfuse] child '{name}' failed: {exc}")
            return None


# The trace of the turn being streamed. Set by `traced_turn`, read by the agent's steps.
_current: ContextVar[Optional[TurnTrace]] = ContextVar("rag_turn_trace", default=None)
_current_internal: ContextVar[Optional[Any]] = ContextVar("rag_internal_trace", default=None)


def get_langfuse() -> Any:
    """Lazily create the client after `.env` is loaded; None when tracing is off."""
    global _client, _client_ready, _warned_missing_keys
    if _client_ready:
        return _client
    if not (os.getenv("LANGFUSE_PUBLIC_KEY") and os.getenv("LANGFUSE_SECRET_KEY")):
        # Not settled yet: a call made before `.env` is loaded must not switch tracing off for good
        if not _warned_missing_keys:
            print("[Langfuse] LANGFUSE_PUBLIC_KEY/SECRET_KEY not set — tracing disabled.")
            _warned_missing_keys = True
        return None
    _client_ready = True
    try:
        from langfuse import Langfuse

        from rag_service.pii import mask_trace_data

        _client = Langfuse(
            environment=os.getenv("LANGFUSE_TRACING_ENVIRONMENT") or "development",
            release=os.getenv("LANGFUSE_RELEASE") or None,
            # Visitors type emails/phone numbers into the chat; never ship them to Langfuse
            mask=mask_trace_data,
        )
        print("📈 Langfuse tracing enabled.")
    except Exception as exc:
        print(f"[Langfuse] init failed, tracing disabled: {exc}")
        _client = None
    return _client


def current_trace() -> Optional[TurnTrace]:
    return _current.get()


def current_internal_trace() -> Optional[Any]:
    return _current_internal.get()


def start_step(name: str, as_type: str = "span", **kwargs: Any) -> Any:
    """Start a child step of the current turn; None when not tracing."""
    trace = _current.get()
    return trace.child(name, as_type, **kwargs) if trace else None


def end_step(obs: Any, **update: Any) -> None:
    """Update (output, level, usage_details, ...) and end a step; no-op for None."""
    if obs is None:
        return
    try:
        if update:
            obs.update(**update)
        obs.end()
    except Exception as exc:
        print(f"[Langfuse] end step failed: {exc}")


def end_step_on_error(obs: Any, exc: BaseException, **update: Any) -> None:
    """End a step its code left through an exception, so the span is still exported.

    A client disconnect (CancelledError / GeneratorExit) is a WARNING, anything else an ERROR.
    """
    if isinstance(exc, (GeneratorExit, asyncio.CancelledError)):
        end_step(obs, level="WARNING", status_message="stream cancelled by client", **update)
    else:
        end_step(obs, level="ERROR", status_message=f"{type(exc).__name__}: {exc}", **update)


def real_model_name(message: Any, fallback: str = "") -> str:
    """Actual provider model name from LangChain response_metadata, falling back to `fallback`."""
    resp_meta = getattr(message, "response_metadata", None)
    if isinstance(resp_meta, dict):
        for key in ("model_name", "model", "model_id"):
            val = resp_meta.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
    return fallback


def usage_from_langchain(message: Any) -> Optional[dict]:
    """Map LangChain `usage_metadata` to Langfuse usage_details without double-counting cached input."""
    meta = getattr(message, "usage_metadata", None)
    if not isinstance(meta, dict) or not meta:
        return None
    raw_input = meta.get("input_tokens")
    raw_output = meta.get("output_tokens")
    raw_total = meta.get("total_tokens")
    details = meta.get("input_token_details")
    cache_read = details.get("cache_read") if isinstance(details, dict) else None

    if cache_read is not None and int(cache_read) > 0:
        cached = int(cache_read)
        uncached_in = max(0, int(raw_input) - cached) if raw_input is not None else None
        usage: dict[str, Optional[int]] = {
            "input": uncached_in,
            "output": int(raw_output) if raw_output is not None else None,
            "cache_read_input_tokens": cached,
        }
        return {k: v for k, v in usage.items() if v is not None} or None

    plain_usage = {
        "input": raw_input,
        "output": raw_output,
        "total": raw_total,
    }
    return {k: int(v) for k, v in plain_usage.items() if v is not None} or None


class UsageCallback(BaseCallbackHandler):
    """Records a child Langfuse `generation` with real model and token usage for every untraced LLM call."""

    def __init__(self) -> None:
        super().__init__()
        self._skip_runs: set[UUID] = set()
        self._run_names: dict[UUID, str] = {}

    def _track_start(
        self,
        serialized: dict[str, Any],
        *,
        run_id: UUID,
        tags: Optional[list[str]] = None,
        metadata: Optional[dict[str, Any]] = None,
        name: Optional[str] = None,
    ) -> None:
        if tags and USAGE_TRACED_TAG in tags:
            self._skip_runs.add(run_id)
            return
        resolved_name = (
            name
            or (metadata or {}).get("run_name")
            or (serialized or {}).get("name")
            or "llm-call"
        )
        self._run_names[run_id] = str(resolved_name)

    def on_chat_model_start(
        self,
        serialized: dict[str, Any],
        messages: list[list[Any]],
        *,
        run_id: UUID,
        tags: Optional[list[str]] = None,
        metadata: Optional[dict[str, Any]] = None,
        name: Optional[str] = None,
        **kwargs: Any,
    ) -> None:
        del messages, kwargs
        self._track_start(serialized, run_id=run_id, tags=tags, metadata=metadata, name=name)

    def on_llm_start(
        self,
        serialized: dict[str, Any],
        prompts: list[str],
        *,
        run_id: UUID,
        tags: Optional[list[str]] = None,
        metadata: Optional[dict[str, Any]] = None,
        name: Optional[str] = None,
        **kwargs: Any,
    ) -> None:
        del prompts, kwargs
        self._track_start(serialized, run_id=run_id, tags=tags, metadata=metadata, name=name)

    def on_llm_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        del error, kwargs
        self._skip_runs.discard(run_id)
        self._run_names.pop(run_id, None)

    def on_llm_end(
        self,
        response: LLMResult,
        *,
        run_id: UUID,
        tags: Optional[list[str]] = None,
        **kwargs: Any,
    ) -> None:
        del kwargs
        run_name = self._run_names.pop(run_id, "llm-call")
        if run_id in self._skip_runs or (tags and USAGE_TRACED_TAG in tags):
            self._skip_runs.discard(run_id)
            return

        turn = current_trace()
        internal = current_internal_trace() if turn is None else None
        if turn is None and internal is None:
            return

        try:
            first_gen = response.generations[0][0] if response.generations and response.generations[0] else None
            msg = getattr(first_gen, "message", None) or first_gen
            usage = usage_from_langchain(msg)
            llm_out = response.llm_output if isinstance(response.llm_output, dict) else {}
            fallback_model = str(llm_out.get("model_name") or llm_out.get("model") or "")
            model_name = real_model_name(msg, fallback_model) or None
            if turn is not None:
                obs = turn.child(run_name, as_type="generation", model=model_name)
            elif internal is not None and hasattr(internal, "start_observation"):
                obs = internal.start_observation(name=run_name, as_type="generation", model=model_name)
            else:
                obs = None
            end_step(obs, usage_details=usage)
        except Exception as exc:
            print(f"[Langfuse] usage callback failed: {exc}")


def _start_turn_trace(message: str, session_id: str, page_context: Optional[dict]) -> Optional[TurnTrace]:
    lf = get_langfuse()
    if lf is None:
        return None
    try:
        from langfuse import propagate_attributes

        with propagate_attributes(session_id=session_id, trace_name=TRACE_NAME, tags=TRACE_TAGS):
            root = lf.start_observation(
                name=TRACE_NAME,
                as_type="agent",
                input={"message": message, "page_context": page_context},
            )
        return TurnTrace(root, session_id)
    except Exception as exc:
        print(f"[Langfuse] trace start failed: {exc}")
        return None


def start_internal_trace(name: str, input: Optional[dict] = None) -> Optional[Any]:
    """Start a standalone Langfuse trace for internal endpoints; None when tracing is off."""
    lf = get_langfuse()
    if lf is None:
        return None
    try:
        from langfuse import propagate_attributes

        with propagate_attributes(trace_name=name, tags=[*TRACE_TAGS, name]):
            return lf.start_observation(
                name=name,
                as_type="span",
                input=input or {},
            )
    except Exception as exc:
        print(f"[Langfuse] internal trace start failed: {exc}")
        return None


@asynccontextmanager
async def internal_trace_scope(name: str, input: Optional[dict] = None) -> AsyncIterator[Optional[Any]]:
    """Run an internal endpoint inside a standalone Langfuse trace so `UsageCallback` records child LLM calls."""
    span = start_internal_trace(name, input=input)
    token = _current_internal.set(span)
    try:
        yield span
    except BaseException as exc:
        end_step_on_error(span, exc)
        raise
    else:
        end_step(span)
    finally:
        _current_internal.reset(token)


def _update_trace_on_event(
    ev: dict,
    trace: TurnTrace,
    open_tools: list[tuple[str, Any]],
    output: list[str],
    tools_used: list[str],
) -> None:
    kind = ev.get("type")
    if kind == "tool_start":
        name = ev.get("name", "tool")
        tools_used.append(name)
        open_tools.append((name, trace.child(name, "tool", input=ev.get("args") or {})))
    elif kind == "tool_end":
        name = ev.get("name", "tool")
        idx = next((i for i, (n, _) in enumerate(open_tools) if n == name), None)
        if idx is not None:
            end_step(open_tools.pop(idx)[1], output=ev.get("result", ""))
    elif kind == "step" and ev.get("status") != "running":
        if ev.get("id") == "answer" and ev.get("mode"):
            trace.flags["answer_mode"] = ev["mode"]
        elif ev.get("id") == "retrieve" and ev.get("before_gate") is not None:
            trace.flags["gate_dropped"] = ev["before_gate"] - ev.get("count", 0)
    elif kind == "token":
        output.append(ev.get("delta", ""))


def _finish_turn_trace(
    trace: TurnTrace,
    open_tools: list[tuple[str, Any]],
    output: list[str],
    tools_used: list[str],
    error: Optional[BaseException],
) -> None:
    for _, obs in open_tools:
        end_step(obs, level="WARNING", status_message="stream ended before tool_end")
    try:
        update: dict[str, Any] = {
            "output": "".join(output),
            "metadata": {"tools": tools_used, **trace.flags},
        }
        if isinstance(error, (GeneratorExit, asyncio.CancelledError)):
            # User pressed stop or the client disconnected: not a failure.
            update["level"] = "WARNING"
            update["status_message"] = "stream cancelled by client"
        elif error is not None:
            update["level"] = "ERROR"
            update["status_message"] = f"{type(error).__name__}: {error}"
        trace.root.update(**update)
        trace.root.end()
    except Exception as exc:
        print(f"[Langfuse] trace end failed: {exc}")


async def traced_turn(
    events: AsyncIterator[dict],
    *,
    message: str,
    session_id: str,
    page_context: Optional[dict] = None,
) -> AsyncGenerator[dict, None]:
    """Wrap the agent's event stream in one trace.

    tool_start/tool_end pairs become `tool` observations, so every agent branch
    is covered without instrumenting each one; streamed tokens become the output.
    """
    trace = _start_turn_trace(message, session_id, page_context)
    if trace is None:
        async for ev in events:
            yield ev
        return

    token = _current.set(trace)
    open_tools: list[tuple[str, Any]] = []
    output: list[str] = []
    tools_used: list[str] = []
    error: Optional[BaseException] = None
    try:
        # The client sends 👍/👎 with this id, so the feedback score lands on this turn's trace
        if trace_id := getattr(trace.root, "trace_id", None):
            yield {"type": "trace", "trace_id": trace_id}
        async for ev in events:
            _update_trace_on_event(ev, trace, open_tools, output, tools_used)
            yield ev
    except BaseException as exc:  # includes cancellation when the client disconnects
        error = exc
        raise
    finally:
        with suppress(ValueError):
            _current.reset(token)  # closed from another context (e.g. client disconnect)
        _finish_turn_trace(trace, open_tools, output, tools_used, error)


def flush() -> None:
    if _client is not None:
        try:
            _client.flush()
        except Exception as exc:
            print(f"[Langfuse] flush failed: {exc}")
