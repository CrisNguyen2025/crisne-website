from __future__ import annotations

import logging

import httpx

log = logging.getLogger(__name__)

from news_worker.client import NextJsJobClient
from news_worker.config import Settings
from news_worker.extractors.base import ExtractionResult, compose_multimodal_text
from news_worker.extractors.pipeline import extract_content
from news_worker.schemas import (
    ClaimedJob,
    JobCompleteExtractedPayload,
    JobCompleteFailedPayload,
    JobCompletePartialPayload,
    JobCompleteReadyPayload,
)
from news_worker.summarizer import consume_last_llm_usage, summarize_content


async def _complete_extract_job(
    job: ClaimedJob,
    client: NextJsJobClient,
    extraction: ExtractionResult,
) -> str:
    """Report an extract job without any LLM call: the item already holds the Agent-Authored summary (ADR-0035)."""
    await client.complete_job(
        job.jobId,
        JobCompleteExtractedPayload(
            attempt=job.attempts,
            extractionMethod=extraction.method,
            title=extraction.title,
            author=extraction.author,
            thumbnailUrl=extraction.thumbnail_url,
            publishedAt=extraction.published_at,
            rawText=extraction.text,
            signals=extraction.signals,
        ),
    )
    return "extracted"


def _is_stale_job_conflict(exc: BaseException) -> bool:
    """Next.js answers 409 when this attempt no longer owns the job (lease reclaimed or reingested)."""
    return isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 409


async def _prepare_job(job: ClaimedJob, client: NextJsJobClient) -> ClaimedJob | None:
    """Prevent stale jobs and explicit media passes from bypassing scan-only mode."""
    if job.origin == "cron" and job.kind != "extract":
        await client.complete_job(
            job.jobId,
            JobCompletePartialPayload(
                attempt=job.attempts,
                extractionMethod="metadata_only",
                extractionError="[AWAITING_ANALYSIS] Chờ Coding Agent phân tích.",
            ),
        )
        return None
    if job.kind == "extract":
        return job.model_copy(
            update={"analysisPass": "default", "forceDeep": False, "skipHeavyMedia": True}
        )
    return job


async def process_single_job(
    job: ClaimedJob,
    client: NextJsJobClient,
    settings: Settings,
) -> str:
    try:
        prepared = await _prepare_job(job, client)
        if prepared is None:
            return "partial"
        job = prepared
        if job.kind == "summarize":
            bundled = (
                compose_multimodal_text(
                    caption=job.existingSignals.caption,
                    article_or_captions=job.existingSignals.articleOrCaptions,
                    whisper_transcript=job.existingSignals.whisperTranscript,
                    vision_slides=job.existingSignals.visionSlides,
                )
                if job.existingSignals
                else ""
            )
            snapshot_text = (bundled or job.rawText or job.feedFallbackText or "").strip()
            if snapshot_text:
                await client.report_stage(job.jobId, "summarizing")
                method = job.extractionMethod or ("article" if (bundled or job.rawText) else "description")
                summary = await summarize_content(
                    job=job,
                    extracted_text=snapshot_text,
                    settings=settings,
                    extraction_method=method,
                )
                await client.complete_job(
                    job.jobId,
                    JobCompleteReadyPayload(
                        attempt=job.attempts,
                        summary=summary,
                        extractionMethod=method,
                        llmUsage=consume_last_llm_usage(),
                    ),
                )
                return "ready"

        await client.report_stage(job.jobId, "extracting")
        extraction = await extract_content(job, settings)
        if not extraction.text.strip() or extraction.method == "metadata_only":
            if extraction.error and not extraction.retryable and "[LOGIN_WALL]" in extraction.error:
                await client.complete_job(
                    job.jobId,
                    JobCompletePartialPayload(
                        attempt=job.attempts,
                        extractionError=extraction.error,
                        title=extraction.title,
                        author=extraction.author,
                        thumbnailUrl=extraction.thumbnail_url,
                        publishedAt=extraction.published_at,
                        extractionMethod="metadata_only",
                        signals=extraction.signals,
                    ),
                )
                return "partial"
            await client.complete_job(
                job.jobId,
                JobCompletePartialPayload(
                    attempt=job.attempts,
                    extractionError=extraction.error or "Không trích xuất được nội dung.",
                    title=extraction.title,
                    author=extraction.author,
                    thumbnailUrl=extraction.thumbnail_url,
                    publishedAt=extraction.published_at,
                    extractionMethod="metadata_only",
                    signals=extraction.signals,
                ),
            )
            return "partial"

        if job.kind == "extract":
            return await _complete_extract_job(job, client, extraction)

        await client.report_stage(job.jobId, "summarizing")
        summary = await summarize_content(
            job=job,
            extracted_text=extraction.text,
            settings=settings,
            fallback_title=extraction.title,
            extraction_method=extraction.method,
        )
        await client.complete_job(
            job.jobId,
            JobCompleteReadyPayload(
                attempt=job.attempts,
                summary=summary,
                extractionMethod=extraction.method,
                author=extraction.author,
                thumbnailUrl=extraction.thumbnail_url,
                publishedAt=extraction.published_at,
                rawText=extraction.text,
                signals=extraction.signals,
                llmUsage=consume_last_llm_usage(),
            ),
        )
        return "ready"
    except Exception as exc:
        if _is_stale_job_conflict(exc):
            # Another attempt owns the job now; reporting a failure would clobber its result
            return "stale"
        message = str(exc).strip()[:500] or "Lỗi xử lý worker"
        try:
            await client.complete_job(
                job.jobId,
                JobCompleteFailedPayload(attempt=job.attempts, error=message, retryable=True),
            )
        except Exception as report_exc:
            log.warning("Failed to mark job %s as failed: %s", job.jobId, report_exc)
        return "failed"
