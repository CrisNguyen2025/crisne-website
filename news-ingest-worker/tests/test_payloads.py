from __future__ import annotations

from unittest.mock import AsyncMock

import httpx
import pytest

from news_worker import processor
from news_worker.config import Settings
from news_worker.extractors.base import ExtractionResult
from news_worker.schemas import (
    ClaimedJob,
    JobCompleteExtractedPayload,
    JobCompleteFailedPayload,
    JobCompletePartialPayload,
    JobCompleteReadyPayload,
    NewsSummaryOutput,
)


def make_job() -> ClaimedJob:
    return ClaimedJob(
        jobId="job-1",
        newsItemId="news-1",
        sourceUrl="https://github.com/a/b",
        canonicalUrl="https://github.com/a/b",
        domain="github.com",
        platform="article",
        origin="manual",
        attempts=2,
    )


def make_summary(**overrides: object) -> NewsSummaryOutput:
    data: dict[str, object] = {
        "title": "Next.js 16 release notes",
        "tldr": "Next.js 16 ships Turbopack by default.",
        "takeaways": ["Turbopack is now the default bundler"],
        "tags": ["nextjs"],
        "language": "en",
    }
    data.update(overrides)
    return NewsSummaryOutput.model_validate(data)


def test_short_takeaways_are_dropped_to_match_zod_min_length() -> None:
    summary = make_summary(takeaways=["RAG", "  ", "Retrieval improves grounding"])
    assert summary.takeaways == ["Retrieval improves grounding"]


def test_keyword_markers_are_kept_in_takeaways_only() -> None:
    summary = make_summary(
        title="**Next.js 16.4** ra mắt",
        tldr="Bản **v16.4** bật Cache Components mặc định.",
        takeaways=["**Cache Components** thành mặc định"],
    )
    assert summary.title == "Next.js 16.4 ra mắt"
    assert summary.tldr == "Bản v16.4 bật Cache Components mặc định."
    assert summary.takeaways == ["**Cache Components** thành mặc định"]


def test_takeaways_accept_up_to_twenty_and_clip_the_rest() -> None:
    points = [f"Concept number {index}" for index in range(1, 23)]
    assert make_summary(takeaways=points[:20]).takeaways == points[:20]
    assert make_summary(takeaways=points).takeaways == points[:20]


def test_ready_payload_clips_author_and_drops_non_http_thumbnail() -> None:
    payload = JobCompleteReadyPayload(
        attempt=2,
        summary=make_summary(),
        extractionMethod="article",
        author="A" * 200,
        thumbnailUrl="data:image/png;base64,xxx",
    )
    assert payload.author is not None and len(payload.author) == 120
    assert payload.thumbnailUrl is None


def test_partial_payload_clips_long_error_and_title() -> None:
    payload = JobCompletePartialPayload(
        extractionError="Whisper: boom | " * 80,
        title="T" * 400,
        author="   ",
    )
    assert len(payload.extractionError) <= 500
    assert payload.title is not None and len(payload.title) == 240
    assert payload.author is None


def test_failed_payload_clips_long_error() -> None:
    payload = JobCompleteFailedPayload(error="x" * 900)
    assert len(payload.error) == 500


def _conflict_error() -> httpx.HTTPStatusError:
    request = httpx.Request("POST", "http://next/api/news/jobs/job-1/complete")
    response = httpx.Response(409, request=request)
    return httpx.HTTPStatusError("conflict", request=request, response=response)


async def test_stale_conflict_does_not_report_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        processor,
        "extract_content",
        AsyncMock(return_value=ExtractionResult(text="Body text " * 50, method="article", title="T")),
    )
    monkeypatch.setattr(processor, "summarize_content", AsyncMock(return_value=make_summary()))
    client = AsyncMock()
    client.complete_job.side_effect = _conflict_error()

    outcome = await processor.process_single_job(make_job(), client, Settings())

    assert outcome == "stale"
    assert client.complete_job.await_count == 1
    sent = client.complete_job.await_args.args[1]
    assert isinstance(sent, JobCompleteReadyPayload)
    assert sent.attempt == 2


async def test_failure_report_carries_attempt(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(processor, "extract_content", AsyncMock(side_effect=RuntimeError("boom")))
    client = AsyncMock()

    outcome = await processor.process_single_job(make_job(), client, Settings())

    assert outcome == "failed"
    sent = client.complete_job.await_args.args[1]
    assert isinstance(sent, JobCompleteFailedPayload)
    assert sent.attempt == 2
    assert sent.error == "boom"


def test_summary_repairs_unbalanced_emphasis_dedupes_takeaways_and_drops_generic_tags() -> None:
    summary = make_summary(
        takeaways=[
            "**Prompt Caching giảm 90% chi phí token đầu vào.",
            "Prompt Caching giảm 90% chi phí token đầu vào với prefix dài hơn 1024 token.",
            "**Hybrid Search** kết hợp **BM25** và vector search.",
        ],
        tags=["tech", "news", "prompt-caching", "ai", "update"],
        contentType="tip",
    )
    assert "**" not in summary.takeaways[0]
    assert summary.takeaways[0].endswith("1024 token.")
    assert len(summary.takeaways) == 2
    assert summary.tags == ["tip", "prompt-caching", "ai"]

    only_generic = make_summary(tags=["news", "tech"])
    assert only_generic.tags == ["news", "tech"]


def test_summary_allows_320_chars_trims_on_sentence_boundary_and_validates_meta() -> None:
    long_takeaway = (
        "Prompt Caching giữ cố định prefix system prompt và tool schemas giữa các lượt gọi API để tái sử dụng KV cache trên server. "
        "Nhờ vậy độ trễ time-to-first-token giảm đáng kể khi agent chạy nhiều vòng tool calling nối tiếp nhau. "
        "Tuy nhiên nếu chèn timestamp động vào đầu prompt thì toàn bộ cache prefix phía sau sẽ bị miss hoàn toàn ngay lập tức trong mọi request."
    )
    assert len(long_takeaway) > 320
    summary = make_summary(
        takeaways=[long_takeaway],
        whyItMatters="Giảm 60% chi phí token khi agent lặp nhiều bước.",
        caveats=["Không dùng timestamp động ở đầu system prompt."],
        codeOrCommands=[{"label": "Enable cache", "language": "ts", "code": "cacheControl: 'ephemeral'"}],
        signalLevel="high",
    )
    assert len(summary.takeaways[0]) <= 320
    assert summary.takeaways[0].endswith(".")
    assert summary.signalLevel == "high"
    assert len(summary.codeOrCommands) == 1


async def test_summarize_fast_path_preserves_job_extraction_method(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured_method: list[str | None] = []

    async def fake_summarize(job, extracted_text, settings, fallback_title=None, extraction_method=None):
        captured_method.append(extraction_method)
        return make_summary()

    monkeypatch.setattr(processor, "summarize_content", fake_summarize)
    client = AsyncMock()
    job = make_job().model_copy(
        update={
            "kind": "summarize",
            "preset": "deep_technical",
            "extractionMethod": "whisper",
            "rawText": "Transcript whisper đã lưu sẵn trên R2.",
        }
    )

    outcome = await processor.process_single_job(job, client, Settings())
    assert outcome == "ready"
    assert captured_method == ["whisper"]
    sent = client.complete_job.await_args.args[1]
    assert isinstance(sent, JobCompleteReadyPayload)
    assert sent.extractionMethod == "whisper"


async def test_extract_job_reports_snapshot_without_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    """ADR-0035: an Agent-Authored capture is only snapshotted; summarize_content must never run."""
    monkeypatch.setattr(
        processor,
        "extract_content",
        AsyncMock(
            return_value=ExtractionResult(
                text="Body text " * 50, method="article", title="Extracted title", author="HF"
            )
        ),
    )
    summarize = AsyncMock(side_effect=AssertionError("extract jobs must not call the LLM"))
    monkeypatch.setattr(processor, "summarize_content", summarize)
    client = AsyncMock()
    job = make_job().model_copy(update={"kind": "extract", "origin": "cron", "analysisPass": "vision", "forceDeep": True})

    outcome = await processor.process_single_job(job, client, Settings())

    assert outcome == "extracted"
    guarded = processor.extract_content.await_args.args[0]
    assert guarded.skipHeavyMedia and not guarded.forceDeep and guarded.analysisPass == "default"
    summarize.assert_not_awaited()
    sent = client.complete_job.await_args.args[1]
    assert isinstance(sent, JobCompleteExtractedPayload)
    assert sent.attempt == 2
    assert sent.extractionMethod == "article"
    assert sent.title == "Extracted title"
    assert sent.rawText is not None and sent.rawText.startswith("Body text")
    assert sent.model_dump(exclude_none=True)["outcome"] == "extracted"


async def test_extract_job_without_text_falls_back_to_partial(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        processor,
        "extract_content",
        AsyncMock(return_value=ExtractionResult(text="", method="metadata_only", error="blocked")),
    )
    summarize = AsyncMock()
    monkeypatch.setattr(processor, "summarize_content", summarize)
    client = AsyncMock()
    job = make_job().model_copy(update={"kind": "extract"})

    outcome = await processor.process_single_job(job, client, Settings())

    assert outcome == "partial"
    summarize.assert_not_awaited()
    assert isinstance(client.complete_job.await_args.args[1], JobCompletePartialPayload)


def test_claimed_job_accepts_extract_kind() -> None:
    job = ClaimedJob.model_validate({**make_job().model_dump(), "kind": "extract"})
    assert job.kind == "extract"


@pytest.mark.parametrize("kind", ["process", "summarize"])
async def test_cron_legacy_job_never_runs_models(monkeypatch: pytest.MonkeyPatch, kind: str) -> None:
    extract = AsyncMock()
    summarize = AsyncMock()
    monkeypatch.setattr(processor, "extract_content", extract)
    monkeypatch.setattr(processor, "summarize_content", summarize)
    job = make_job().model_copy(update={"kind": kind, "origin": "cron", "rawText": "Existing text"})
    client = AsyncMock()
    assert await processor.process_single_job(job, client, Settings()) == "partial"
    extract.assert_not_awaited()
    summarize.assert_not_awaited()
    client.complete_job.assert_awaited_once()
