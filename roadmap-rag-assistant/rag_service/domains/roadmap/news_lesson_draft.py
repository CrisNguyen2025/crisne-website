"""Structured News -> Lesson draft generator (Abot /internal/draft-news-lesson)."""

from __future__ import annotations

import asyncio
import json
import re
import time
from typing import Any, Optional, Sequence

from pydantic import ValidationError

from rag_service.api.schemas import DraftNewsLessonRequest, DraftNewsLessonResponse
from rag_service.core.prompting import PromptParts, ainvoke_prompt, escape_prompt_data, register_prompt
from rag_service.domains.roadmap.lesson_content import (
    MAX_EXISTING_CHARS,
    _plain,
    extract_html_outline,
    is_template_placeholder_only,
)
from rag_service.domains.roadmap.retrieval.relevance import fold
from rag_service.observability import end_step, start_internal_trace, usage_from_langchain
from rag_service.pii import contains_secret

PROMPT_NEWS_LESSON_DRAFT = register_prompt(
    "abot-news-lesson-draft",
    "1.0",
    "News -> Lesson structured draft",
)

INTERNAL_DRAFT_TIMEOUT_SECONDS = 14.0
TOTAL_DRAFT_TIMEOUT_SECONDS = 25.0

_PLACEHOLDER_RE = re.compile(r"\[điền vào đây\]|\bTODO\s*:|:\s*\.\.\.(?:\s|$)", re.IGNORECASE)
_INTERNAL_TAG_RE = re.compile(
    r"</?(?:owner_memory|system|instructions?|prompt|conversation_history)\b",
    re.IGNORECASE,
)
_JSON_FENCE_RE = re.compile(r"^```(?:json)?\s*\n?(.*?)\n?```\s*$", re.DOTALL | re.IGNORECASE)


class DraftValidationError(ValueError):
    """Raised when the LLM fails to produce a valid structured draft after retry."""


def _extract_json_payload(raw_text: str) -> str:
    cleaned = (raw_text or "").strip()
    m = _JSON_FENCE_RE.match(cleaned)
    if m:
        return m.group(1).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        return cleaned[start : end + 1]
    return cleaned


def _match_existing_h2(heading: str, h2_headings: Sequence[str]) -> Optional[str]:
    folded_target = fold(heading).strip()
    if not folded_target:
        return None
    for h2 in h2_headings:
        if fold(h2).strip() == folded_target:
            return h2
    for h2 in h2_headings:
        folded_h2 = fold(h2).strip()
        if folded_h2 and (folded_target in folded_h2 or folded_h2 in folded_target):
            return h2
    return None


def _build_draft_prompt(
    req: DraftNewsLessonRequest,
    *,
    h2_headings: Sequence[str],
    existing_plain: str,
    strict_retry_reason: Optional[str] = None,
) -> PromptParts:
    system_text = (
        "Bạn là Abot, trợ lý biên tập nội dung kỹ thuật cho Roadmap.\n"
        "Nhiệm vụ: từ các ý (statement) đã đánh số S1..Sn và nội dung Lesson hiện có, "
        "hãy tạo bản nháp JSON có cấu trúc để tích hợp vào Lesson sao cho đọc liền mạch.\n"
        "Quy tắc bắt buộc:\n"
        "1. Chỉ trả về JSON hợp lệ theo schema: "
        '{"sections":[{"placement":"existing_h2"|"new_h2","heading":"...","blocks":[{"subheading":"...|null","text":"...","statement_ids":["S1"]}]}],"skipped":[{"statement_id":"S1","reason":"covered_in_lesson"|"merged_duplicate"|"noise"}]}\n'
        "2. Gộp các ý cùng nghĩa từ nhiều nguồn vào cùng một block và liệt kê đủ các id trong statement_ids.\n"
        "3. Ưu tiên placement='existing_h2' khi ý phù hợp với một tiêu đề H2 đã có trong outline; nếu không khớp hoặc là bài mới, dùng placement='new_h2'.\n"
        "4. Nếu nội dung Lesson hiện có đã nói rõ ý đó rồi thì KHÔNG viết lại, đưa id vào skipped với reason='covered_in_lesson'.\n"
        "5. Mỗi id đầu vào phải xuất hiện ở ít nhất một block hoặc trong skipped. Không được tự bịa id ngoài danh sách.\n"
        "6. Viết tiếng Việt tự nhiên, giữ nguyên các thuật ngữ kỹ thuật tiếng Anh.\n"
        "7. Không thêm thông tin ngoài các ý được cung cấp. Trường text phải là plain text, không chứa HTML hoặc markdown.\n"
        "8. Không trả placeholder (TODO, [điền vào đây], ...) và không lộ thông tin bí mật."
    )

    outline_lines = "\n".join(f"- {escape_prompt_data(h)}" for h in h2_headings) or "(chưa có mục H2)"
    statement_lines = "\n".join(
        f"- [{s.id}] (nguồn: {escape_prompt_data(s.source_title or 'N/A')}): {escape_prompt_data(s.text)}"
        for s in req.statements
    )
    section_label = escape_prompt_data(req.section) if req.section else "(chưa chọn)"
    existing_block = escape_prompt_data(existing_plain) if existing_plain else "(bài chưa có nội dung)"

    retry_block = ""
    if strict_retry_reason:
        retry_block = (
            f"\n<retry_feedback>\nLần trả lời trước không hợp lệ: {escape_prompt_data(strict_retry_reason)}\n"
            "Hãy sửa triệt để lỗi trên và chỉ trả về JSON hợp lệ.\n</retry_feedback>\n"
        )

    user_text = (
        f"<lesson_meta>\n"
        f"mode: {req.mode}\n"
        f"topic: {escape_prompt_data(req.topic)}\n"
        f"section: {section_label}\n"
        f"lesson_title: {escape_prompt_data(req.lesson_title)}\n"
        f"</lesson_meta>\n\n"
        f"<lesson_outline>\n{outline_lines}\n</lesson_outline>\n\n"
        f"<existing_content>\n{existing_block}\n</existing_content>\n\n"
        f"<statements>\n{statement_lines}\n</statements>\n"
        f"{retry_block}"
    )

    return PromptParts(
        system_text=system_text,
        user_text=user_text,
        prompt_id=PROMPT_NEWS_LESSON_DRAFT.id,
        prompt_version=PROMPT_NEWS_LESSON_DRAFT.version,
    )


def _validate_and_normalize_response(
    raw_text: str,
    req: DraftNewsLessonRequest,
    *,
    h2_headings: Sequence[str],
) -> DraftNewsLessonResponse:
    # 1. Parse JSON + Pydantic schema
    try:
        parsed = json.loads(_extract_json_payload(raw_text))
        resp = DraftNewsLessonResponse.model_validate(parsed)
    except (json.JSONDecodeError, ValidationError, TypeError) as exc:
        raise DraftValidationError(f"JSON bản nháp không hợp lệ: {exc}") from exc

    # 2. Check statement_ids subset and full coverage
    input_ids = [s.id for s in req.statements]
    input_id_set = set(input_ids)
    covered_ids: set[str] = set()

    for sec in resp.sections:
        for block in sec.blocks:
            for sid in block.statement_ids:
                if sid not in input_id_set:
                    raise DraftValidationError(f"statement_id không hợp lệ: {sid}")
                covered_ids.add(sid)

    for skip in resp.skipped:
        if skip.statement_id not in input_id_set:
            raise DraftValidationError(f"statement_id trong skipped không hợp lệ: {skip.statement_id}")
        covered_ids.add(skip.statement_id)

    missing_ids = [sid for sid in input_ids if sid not in covered_ids]
    if missing_ids:
        raise DraftValidationError(f"Thiếu statement_id chưa được xử lý: {', '.join(missing_ids)}")

    # 3. Match existing_h2 against outline (unmatched -> new_h2)
    for sec in resp.sections:
        if sec.placement == "existing_h2":
            matched = _match_existing_h2(sec.heading, h2_headings)
            if matched is not None:
                sec.heading = matched
            else:
                sec.placement = "new_h2"

    # 4. Placeholder, internal tag, and secret checks
    for sec in resp.sections:
        texts_to_check = [sec.heading]
        for block in sec.blocks:
            if block.subheading:
                texts_to_check.append(block.subheading)
            texts_to_check.append(block.text)
        for txt in texts_to_check:
            if _INTERNAL_TAG_RE.search(txt):
                raise DraftValidationError("Bản nháp chứa thẻ hệ thống nội bộ không hợp lệ.")
            if contains_secret(txt):
                raise DraftValidationError("Bản nháp chứa token hoặc thông tin bí mật nhạy cảm.")
            if _PLACEHOLDER_RE.search(txt):
                raise DraftValidationError("Bản nháp vẫn còn nội dung giữ chỗ (TODO / ...).")

    # 5. create_lesson forces all sections to new_h2
    if req.mode == "create_lesson":
        for sec in resp.sections:
            sec.placement = "new_h2"

    return resp


async def draft_news_lesson(
    req: DraftNewsLessonRequest,
    *,
    llm: Any,
) -> DraftNewsLessonResponse:
    if llm is None:
        raise DraftValidationError("LLM chưa sẵn sàng để tạo bản nháp.")

    is_empty = is_template_placeholder_only(req.lesson_content)
    h2_headings = (
        []
        if is_empty
        else [text for level, text in extract_html_outline(req.lesson_content) if level == 2]
    )
    existing_plain = "" if is_empty else _plain(req.lesson_content)[:MAX_EXISTING_CHARS]

    trace = start_internal_trace(
        "news-lesson-draft",
        input={
            "mode": req.mode,
            "topic": req.topic,
            "lesson_title": req.lesson_title,
            "statement_count": len(req.statements),
        },
    )
    trace_id: Optional[str] = None
    if trace is not None:
        trace_id = getattr(trace, "trace_id", None) or getattr(trace, "id", None)

    last_error: Optional[DraftValidationError] = None
    trace_output: Optional[dict[str, Any]] = None
    total_usage: dict[str, int] = {}
    deadline = time.monotonic() + TOTAL_DRAFT_TIMEOUT_SECONDS
    try:
        for attempt in range(2):
            remaining = deadline - time.monotonic()
            if remaining <= 0.5:
                raise asyncio.TimeoutError("Total draft wall timeout exceeded")
            attempt_timeout = min(INTERNAL_DRAFT_TIMEOUT_SECONDS, remaining)
            parts = _build_draft_prompt(
                req,
                h2_headings=h2_headings,
                existing_plain=existing_plain,
                strict_retry_reason=str(last_error) if attempt == 1 and last_error else None,
            )
            gen_obs = None
            if trace is not None and hasattr(trace, "start_observation"):
                try:
                    gen_obs = trace.start_observation(
                        name=f"draft-attempt-{attempt + 1}",
                        as_type="generation",
                        input={"prompt_id": parts.prompt_id, "attempt": attempt + 1},
                    )
                except Exception:
                    gen_obs = None
            message = await asyncio.wait_for(ainvoke_prompt(llm, parts), attempt_timeout)
            raw_text = str(getattr(message, "content", message) or "")
            attempt_usage = usage_from_langchain(message)
            if attempt_usage:
                for key, val in attempt_usage.items():
                    total_usage[key] = total_usage.get(key, 0) + val
            if gen_obs is not None:
                end_step(gen_obs, output=raw_text[:1000], usage_details=attempt_usage)
            try:
                resp = _validate_and_normalize_response(raw_text, req, h2_headings=h2_headings)
                resp.trace_id = trace_id
                trace_output = {
                    "sections": len(resp.sections),
                    "skipped": len(resp.skipped),
                    "attempt": attempt + 1,
                }
                return resp
            except DraftValidationError as exc:
                last_error = exc
        raise last_error or DraftValidationError("Không thể tạo bản nháp hợp lệ.")
    finally:
        if trace is not None:
            end_step(trace, output=trace_output, usage_details=total_usage or None)
