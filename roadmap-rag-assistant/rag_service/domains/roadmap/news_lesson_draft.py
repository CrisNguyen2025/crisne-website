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
from rag_service.observability import (
    USAGE_TRACED_TAG,
    end_step,
    real_model_name,
    start_internal_trace,
    usage_from_langchain,
)
from rag_service.pii import contains_secret

PROMPT_NEWS_LESSON_DRAFT = register_prompt(
    "abot-news-lesson-draft",
    "1.1",
    "News -> Lesson structured draft",
)

INTERNAL_DRAFT_TIMEOUT_SECONDS = 14.0
INTERNAL_DRAFT_LARGE_TIMEOUT_SECONDS = 19.0
TOTAL_DRAFT_TIMEOUT_SECONDS = 26.0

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
        "Bạn là Cbot, trợ lý biên tập nội dung kỹ thuật cho Roadmap trên hệ thống CGent.\n"
        "Nhiệm vụ: từ các ý (statement) đã đánh số S1..Sn và nội dung Lesson hiện có, "
        "hãy tạo bản nháp JSON có cấu trúc để tích hợp vào Lesson sao cho đọc liền mạch.\n"
        "Quy tắc bắt buộc:\n"
        "1. Chỉ trả về JSON hợp lệ theo schema: "
        '{"sections":[{"placement":"existing_h2"|"new_h2","heading":"...","blocks":[{"kind":"paragraph"|"bullet_list"|"callout"|"code","subheading":"...|null","text":"...","items":["..."]|null,"callout_tone":"info"|"warning"|null,"language":"...|null","statement_ids":["S1"]}]}],"skipped":[{"statement_id":"S1","reason":"covered_in_lesson"|"merged_duplicate"|"noise"}]}\n'
        "2. Chọn kind phù hợp cho từng block: 'paragraph' cho mạch giải thích liền mạch; 'bullet_list' kèm items (2-8 mục) cho danh sách bước/cơ chế/so sánh; 'callout' kèm callout_tone ('info'|'warning') cho hạn chế hoặc lưu ý quan trọng; 'code' kèm language chỉ khi ý nguồn có CLI/API/config thực tế.\n"
        "3. Gộp các ý cùng nghĩa từ nhiều nguồn vào cùng một block và liệt kê đủ các id trong statement_ids.\n"
        "4. Ưu tiên placement='existing_h2' khi ý phù hợp với một tiêu đề H2 đã có trong outline; nếu không khớp hoặc là bài mới, dùng placement='new_h2'.\n"
        "5. Nếu nội dung Lesson hiện có đã nói rõ ý đó rồi thì KHÔNG viết lại, đưa id vào skipped với reason='covered_in_lesson'.\n"
        "6. Mỗi id đầu vào phải xuất hiện ở ít nhất một block hoặc trong skipped. Không được tự bịa id ngoài danh sách.\n"
        "7. Viết tiếng Việt tự nhiên, giữ nguyên các thuật ngữ kỹ thuật tiếng Anh.\n"
        "8. Không thêm thông tin ngoài các ý được cung cấp. Trường text phải là plain text, không chứa thẻ HTML.\n"
        "9. Không trả placeholder (TODO, [điền vào đây], ...) và không lộ thông tin bí mật."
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


def _check_statement_coverage(resp: DraftNewsLessonResponse, req: DraftNewsLessonRequest) -> None:
    input_ids = [s.id for s in req.statements]
    input_id_set = set(input_ids)
    used_in_blocks: set[str] = set()

    for sec in resp.sections:
        for block in sec.blocks:
            for sid in block.statement_ids:
                if sid not in input_id_set:
                    raise DraftValidationError(f"statement_id không hợp lệ: {sid}")
                used_in_blocks.add(sid)

    deduped_skipped = []
    seen_skipped: set[str] = set()
    for skip in resp.skipped:
        if skip.statement_id not in input_id_set:
            raise DraftValidationError(f"statement_id trong skipped không hợp lệ: {skip.statement_id}")
        if skip.statement_id in used_in_blocks or skip.statement_id in seen_skipped:
            continue
        seen_skipped.add(skip.statement_id)
        deduped_skipped.append(skip)
    resp.skipped = deduped_skipped

    covered_ids = used_in_blocks | seen_skipped
    missing_ids = [sid for sid in input_ids if sid not in covered_ids]
    if missing_ids:
        raise DraftValidationError(f"Thiếu statement_id chưa được xử lý: {', '.join(missing_ids)}")


def _normalize_section_placements(
    resp: DraftNewsLessonResponse,
    req: DraftNewsLessonRequest,
    h2_headings: Sequence[str],
) -> None:
    for sec in resp.sections:
        if req.mode == "create_lesson":
            sec.placement = "new_h2"
            continue
        if sec.placement == "existing_h2":
            matched = _match_existing_h2(sec.heading, h2_headings)
            if matched is not None:
                sec.heading = matched
            else:
                sec.placement = "new_h2"


def _iter_section_texts(sec: Any) -> list[str]:
    texts = [sec.heading]
    for block in sec.blocks:
        if block.subheading:
            texts.append(block.subheading)
        texts.append(block.text)
        if block.items:
            texts.extend(block.items)
    return texts


def _check_draft_safety(resp: DraftNewsLessonResponse) -> None:
    for sec in resp.sections:
        for txt in _iter_section_texts(sec):
            if _INTERNAL_TAG_RE.search(txt):
                raise DraftValidationError("Bản nháp chứa thẻ hệ thống nội bộ không hợp lệ.")
            if contains_secret(txt):
                raise DraftValidationError("Bản nháp chứa token hoặc thông tin bí mật nhạy cảm.")
            if _PLACEHOLDER_RE.search(txt):
                raise DraftValidationError("Bản nháp vẫn còn nội dung giữ chỗ (TODO / ...).")


def _validate_and_normalize_response(
    raw_text: str,
    req: DraftNewsLessonRequest,
    *,
    h2_headings: Sequence[str],
) -> DraftNewsLessonResponse:
    try:
        parsed = json.loads(_extract_json_payload(raw_text))
        resp = DraftNewsLessonResponse.model_validate(parsed)
    except (json.JSONDecodeError, ValidationError, TypeError) as exc:
        raise DraftValidationError(f"JSON bản nháp không hợp lệ: {exc}") from exc

    _check_statement_coverage(resp, req)
    _normalize_section_placements(resp, req, h2_headings)
    _check_draft_safety(resp)
    return resp


def _start_generation_obs(trace: Any, prompt_id: str, attempt: int) -> Any:
    if trace is None or not hasattr(trace, "start_observation"):
        return None
    try:
        return trace.start_observation(
            name=f"draft-attempt-{attempt + 1}",
            as_type="generation",
            input={"prompt_id": prompt_id, "attempt": attempt + 1},
        )
    except Exception:
        return None


def _attempt_timeout(
    req: DraftNewsLessonRequest,
    existing_plain: str,
    remaining: float,
) -> float:
    base = (
        INTERNAL_DRAFT_LARGE_TIMEOUT_SECONDS
        if (len(req.statements) > 12 or len(existing_plain) > 4000)
        else INTERNAL_DRAFT_TIMEOUT_SECONDS
    )
    return min(base, remaining)


def _record_usage(total_usage: dict[str, int], message: Any) -> dict[str, int] | None:
    attempt_usage = usage_from_langchain(message)
    for key, val in (attempt_usage or {}).items():
        total_usage[key] = total_usage.get(key, 0) + val
    return attempt_usage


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
    trace_id = (getattr(trace, "trace_id", None) or getattr(trace, "id", None)) if trace else None

    last_error: Optional[DraftValidationError] = None
    trace_output: Optional[dict[str, Any]] = None
    total_usage: dict[str, int] = {}
    deadline = time.monotonic() + TOTAL_DRAFT_TIMEOUT_SECONDS
    try:
        for attempt in range(2):
            remaining = deadline - time.monotonic()
            if remaining <= 0.5:
                raise asyncio.TimeoutError("Total draft wall timeout exceeded")
            parts = _build_draft_prompt(
                req,
                h2_headings=h2_headings,
                existing_plain=existing_plain,
                strict_retry_reason=str(last_error) if attempt == 1 and last_error else None,
            )
            gen_obs = _start_generation_obs(trace, parts.prompt_id, attempt)
            try:
                message = await asyncio.wait_for(
                    ainvoke_prompt(llm, parts, tags=[USAGE_TRACED_TAG]),
                    _attempt_timeout(req, existing_plain, remaining),
                )
            except asyncio.TimeoutError:
                if attempt == 0 and (deadline - time.monotonic()) >= 7.5:
                    last_error = DraftValidationError(
                        "Lần gọi trước quá thời gian; hãy rút gọn câu chữ và chỉ trả JSON hợp lệ."
                    )
                    continue
                raise
            raw_text = str(getattr(message, "content", message) or "")
            attempt_usage = _record_usage(total_usage, message)
            if gen_obs is not None:
                end_step(
                    gen_obs,
                    model=real_model_name(message, ""),
                    output=raw_text[:1000],
                    usage_details=attempt_usage,
                )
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
