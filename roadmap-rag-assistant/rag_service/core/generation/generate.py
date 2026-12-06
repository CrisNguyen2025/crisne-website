"""Section 2 — LLM Generation.

Streams the model output. Temperature and model are set when the chat model is built
(see DomainProfile.temperature); this module only drives the stream and keeps the merged
message for usage accounting.
"""

from __future__ import annotations

from typing import Any, AsyncGenerator

from rag_service.core.prompting import PromptParts, astream_prompt


class StreamResult:
    """Filled while `astream` runs; read after the loop ends."""

    def __init__(self) -> None:
        self.merged: Any = None

    @property
    def text(self) -> str:
        return getattr(self.merged, "content", "") or ""


async def astream(
    llm: Any,
    prompt: str | PromptParts,
    result: StreamResult,
    reasoning: bool = False,
    tags: list[str] | None = None,
) -> AsyncGenerator[tuple[str, str], None]:
    """Yield ("text", delta), plus ("reasoning", delta) when `reasoning` is asked for.

    Exceptions propagate so the pipeline can trip the circuit breaker. Reasoning models (gpt-oss on
    Groq) stream their reasoning apart from the answer; LangChain puts it in
    `additional_kwargs["reasoning_content"]`. It is never part of the answer text.
    """
    async for chunk in astream_prompt(llm, prompt, tags=tags):
        result.merged = chunk if result.merged is None else result.merged + chunk
        thought = (getattr(chunk, "additional_kwargs", None) or {}).get("reasoning_content") if reasoning else None
        if isinstance(thought, str) and thought:
            yield "reasoning", thought
        if getattr(chunk, "content", None):
            yield "text", chunk.content
