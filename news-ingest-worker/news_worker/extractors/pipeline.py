from __future__ import annotations

import asyncio
import shutil
import tempfile
from dataclasses import dataclass, field
from typing import Any

from news_worker.config import Settings
from news_worker.extractors import (
    article,
    facebook,
    github,
    media,
    pdf_arxiv,
    tiktok,
    x_twitter,
    youtube,
)
from news_worker.extractors.base import (
    ExtractionResult,
    compose_multimodal_text,
    count_meaningful_words,
    has_meaningful_text,
)
from news_worker.extractors.cleaner import is_substantive_description
from news_worker.schemas import ClaimedJob, ExtractionMethod, SignalChannels

MEDIA_TIER_TIMEOUT_SECONDS = 180.0


async def _extract_video_tiers(
    url: str,
    job_id: str,
    settings: Settings,
    title: str | None,
    author: str | None,
    thumbnail_url: str | None,
    published_at: str | None,
    errors: list[str],
    duration: float | None,
    media_url: str | None = None,
) -> ExtractionResult:
    tmp_dir = tempfile.mkdtemp(prefix=f"news-{job_id}-")
    try:
        # Tier 2: Audio transcript via Groq Whisper
        try:
            transcript = await asyncio.wait_for(
                media.transcribe_audio_with_whisper(
                    url, tmp_dir, settings, duration=duration, media_url=media_url
                ),
                timeout=MEDIA_TIER_TIMEOUT_SECONDS,
            )
            if count_meaningful_words(transcript) >= settings.min_transcript_words:
                return ExtractionResult(
                    text=transcript,
                    method="whisper",
                    title=title,
                    author=author,
                    thumbnail_url=thumbnail_url,
                    published_at=published_at,
                    signals=SignalChannels(whisperTranscript=transcript),
                )
            if transcript:
                errors.append("Transcript audio quá ngắn, chuyển sang đọc frame.")
        except Exception as exc:
            errors.append(f"Whisper: {exc}")

        # Tier 3: Keyframe / slide extraction via Gemini Vision
        try:
            vision_text = await asyncio.wait_for(
                media.extract_slides_with_vision(
                    url, tmp_dir, settings, duration=duration, media_url=media_url
                ),
                timeout=MEDIA_TIER_TIMEOUT_SECONDS,
            )
            if vision_text.strip():
                clean_vision = vision_text.strip()
                return ExtractionResult(
                    text=clean_vision,
                    method="vision",
                    title=title,
                    author=author,
                    thumbnail_url=thumbnail_url,
                    published_at=published_at,
                    signals=SignalChannels(visionSlides=clean_vision),
                )
            errors.append("Vision không đọc được chữ/nội dung trên frame.")
        except Exception as exc:
            errors.append(f"Vision: {exc}")

        return ExtractionResult(
            text="",
            method="metadata_only",
            title=title,
            author=author,
            thumbnail_url=thumbnail_url,
            published_at=published_at,
            error=" | ".join(errors) if errors else "Không trích xuất được nội dung video.",
        )
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


async def _try_youtube_oembed_and_captions(
    url: str,
    job: ClaimedJob,
    settings: Settings,
) -> tuple[str | None, str | None, str | None, ExtractionResult | None]:
    oembed = await youtube.fetch_youtube_oembed(url)
    title = oembed.get("title")
    author = oembed.get("author")
    thumbnail_url = oembed.get("thumbnail_url")

    video_id = youtube.extract_youtube_video_id(url)
    if video_id and not job.forceDeep:
        captions = await youtube.fetch_youtube_captions(video_id)
        if has_meaningful_text(captions, settings.min_description_chars):
            return (
                title,
                author,
                thumbnail_url,
                ExtractionResult(
                    text=captions or "",
                    method="captions",
                    title=title,
                    author=author,
                    thumbnail_url=thumbnail_url,
                    published_at=None,
                    signals=SignalChannels(articleOrCaptions=captions or ""),
                ),
            )
    return title, author, thumbnail_url, None


async def _handle_metadata_error(
    url: str,
    job: ClaimedJob,
    settings: Settings,
    exc: Exception,
    title: str | None,
    author: str | None,
    thumbnail_url: str | None,
    published_at: str | None,
    errors: list[str],
) -> tuple[str | None, ExtractionResult | None]:
    if job.platform != "tiktok" or not tiktok.is_permanent_media_block_error(exc):
        errors.append(f"Metadata: {exc}")
        return None, None

    if not job.forceDeep and is_substantive_description(title, settings.min_description_chars):
        return None, ExtractionResult(
            text=(title or "").strip(),
            method="description",
            title=title,
            author=author,
            thumbnail_url=thumbnail_url,
            published_at=published_at,
        )

    media_url = await tiktok.resolve_tiktok_via_fallback_api(url, settings)
    if media_url:
        return media_url, None

    return None, ExtractionResult(
        text="",
        method="metadata_only",
        title=title,
        author=author,
        thumbnail_url=thumbnail_url,
        published_at=published_at,
        error=tiktok.format_blocked_error(exc),
    )


@dataclass
class _MediaInfo:
    title: str | None = None
    author: str | None = None
    thumbnail_url: str | None = None
    published_at: str | None = None
    description: str = ""
    duration: float | None = None
    media_url: str | None = None
    is_audio_only: bool = False
    errors: list[str] = field(default_factory=list)

    def result(
        self,
        text: str,
        method: ExtractionMethod,
        error: str | None = None,
        signals: SignalChannels | None = None,
    ) -> ExtractionResult:
        return ExtractionResult(
            text=text,
            method=method,
            title=self.title,
            author=self.author,
            thumbnail_url=self.thumbnail_url,
            published_at=self.published_at,
            error=error,
            signals=signals,
        )


def _apply_metadata(info: _MediaInfo, meta: dict[str, Any]) -> None:
    info.title = meta.get("title") or info.title
    info.author = meta.get("author") or info.author
    info.thumbnail_url = meta.get("thumbnail_url") or info.thumbnail_url
    info.published_at = meta.get("published_at") or info.published_at
    info.description = str(meta.get("description") or "")
    raw_duration = meta.get("duration")
    info.duration = float(raw_duration) if isinstance(raw_duration, (int, float)) else None
    info.is_audio_only = meta.get("is_audio_only") is True


async def _load_media_info(
    url: str,
    lookup_url: str,
    is_photo_url: bool,
    job: ClaimedJob,
    settings: Settings,
) -> tuple[_MediaInfo, ExtractionResult | None]:
    info = _MediaInfo()
    if job.platform == "youtube":
        info.title, info.author, info.thumbnail_url, early = await _try_youtube_oembed_and_captions(
            url, job, settings
        )
        if early is not None:
            return info, early
    elif job.platform == "tiktok":
        oembed = await tiktok.fetch_tiktok_oembed(lookup_url)
        info.title = oembed.get("title")
        info.author = oembed.get("author")
        info.thumbnail_url = oembed.get("thumbnail_url")
    elif job.platform == "facebook":
        try:
            fb_og = await facebook.fetch_facebook_og_metadata(lookup_url, settings)
            info.title = fb_og.title
            info.description = fb_og.description
            if fb_og.image_urls:
                info.thumbnail_url = fb_og.image_urls[0]
        except Exception as exc:
            info.errors.append(f"Facebook OG: {exc}")

    try:
        _apply_metadata(info, await media.fetch_video_metadata(lookup_url, settings=settings))
    except Exception as exc:
        if is_photo_url:
            # Photo posts still have the page HTML / fallback picker to read slides from.
            info.errors.append(f"Metadata: {exc}")
            return info, None
        info.media_url, fallback_result = await _handle_metadata_error(
            url,
            job,
            settings,
            exc,
            info.title,
            info.author,
            info.thumbnail_url,
            info.published_at,
            info.errors,
        )
        if fallback_result is not None:
            return info, fallback_result
    return info, None


def _photo_post_error(message: str, errors: list[str]) -> str:
    combined = " | ".join([*errors, message])
    if any(tiktok.is_ip_or_geo_block_error(err) for err in errors):
        return tiktok.format_blocked_error(combined)
    return combined


async def _extract_tiktok_photo_post(
    url: str,
    lookup_url: str,
    job_id: str,
    settings: Settings,
    info: _MediaInfo,
) -> ExtractionResult:
    image_urls = await tiktok.fetch_tiktok_photo_image_urls(lookup_url, settings)
    if not image_urls:
        image_urls = await tiktok.resolve_tiktok_photos_via_fallback_api(url, settings)
    if not image_urls:
        return info.result(
            "",
            "metadata_only",
            _photo_post_error(
                "[PHOTO_POST] Không lấy được danh sách ảnh của bài ảnh TikTok.", info.errors
            ),
        )

    tmp_dir = tempfile.mkdtemp(prefix=f"news-{job_id}-")
    try:
        vision_text = await asyncio.wait_for(
            media.extract_photo_post_with_vision(image_urls, tmp_dir, settings),
            timeout=MEDIA_TIER_TIMEOUT_SECONDS,
        )
    except Exception as exc:
        info.errors.append(f"Vision: {exc}")
        vision_text = ""
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    vision_text = vision_text.strip()
    if not vision_text:
        return info.result(
            "",
            "metadata_only",
            _photo_post_error("[PHOTO_POST] Vision không đọc được nội dung ảnh.", info.errors),
        )
    caption = (info.description or info.title or "").strip()
    text = f"{caption}\n\n{vision_text}" if caption else vision_text
    return info.result(
        text,
        "vision",
        signals=SignalChannels(caption=caption or None, visionSlides=vision_text),
    )


async def _run_whisper_video_pass(
    url: str,
    job_id: str,
    settings: Settings,
    info: _MediaInfo,
    caption: str,
    cached_whisper: str,
) -> ExtractionResult:
    if cached_whisper:
        combined = compose_multimodal_text(caption=caption or None, whisper_transcript=cached_whisper)
        return info.result(
            combined or cached_whisper,
            "whisper",
            signals=SignalChannels(caption=caption or None, whisperTranscript=cached_whisper),
        )
    tmp_dir = tempfile.mkdtemp(prefix=f"news-{job_id}-")
    try:
        transcript = (
            await asyncio.wait_for(
                media.transcribe_audio_with_whisper(
                    url, tmp_dir, settings, duration=info.duration, media_url=info.media_url
                ),
                timeout=MEDIA_TIER_TIMEOUT_SECONDS,
            )
        ).strip()
    except Exception as exc:
        info.errors.append(f"Whisper: {exc}")
        transcript = ""
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
    if not transcript:
        return info.result("", "metadata_only", " | ".join(info.errors) or "Whisper không đọc được âm thanh.")
    combined = compose_multimodal_text(caption=caption or None, whisper_transcript=transcript)
    return info.result(
        combined or transcript,
        "whisper",
        signals=SignalChannels(caption=caption or None, whisperTranscript=transcript),
    )


async def _run_vision_video_pass(
    url: str,
    lookup_url: str,
    is_photo_url: bool,
    job: ClaimedJob,
    settings: Settings,
    info: _MediaInfo,
    caption: str,
    cached_vision: str,
) -> ExtractionResult:
    if cached_vision:
        combined = compose_multimodal_text(caption=caption or None, vision_slides=cached_vision)
        return info.result(
            combined or cached_vision,
            "vision",
            signals=SignalChannels(caption=caption or None, visionSlides=cached_vision),
        )
    if job.platform == "tiktok":
        detected_slides = await tiktok.detect_tiktok_slide_urls(url, lookup_url, settings)
        if detected_slides or is_photo_url or info.is_audio_only:
            return await _extract_tiktok_photo_post(url, lookup_url, job.jobId, settings, info)
    tmp_dir = tempfile.mkdtemp(prefix=f"news-{job.jobId}-")
    try:
        vision_text = (
            await asyncio.wait_for(
                media.extract_slides_with_vision(
                    url, tmp_dir, settings, duration=info.duration, media_url=info.media_url
                ),
                timeout=MEDIA_TIER_TIMEOUT_SECONDS,
            )
        ).strip()
    except Exception as exc:
        info.errors.append(f"Vision: {exc}")
        vision_text = ""
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
    if not vision_text:
        return info.result("", "metadata_only", " | ".join(info.errors) or "Vision không đọc được nội dung hình.")
    combined = compose_multimodal_text(caption=caption or None, vision_slides=vision_text)
    return info.result(
        combined or vision_text,
        "vision",
        signals=SignalChannels(caption=caption or None, visionSlides=vision_text),
    )


def _format_hybrid_outcome(
    info: _MediaInfo,
    caption: str,
    whisper_text: str,
    vision_text: str,
) -> ExtractionResult:
    if whisper_text and vision_text:
        combined = compose_multimodal_text(
            caption=caption or None,
            whisper_transcript=whisper_text,
            vision_slides=vision_text,
        )
        return info.result(
            combined,
            "hybrid",
            signals=SignalChannels(
                caption=caption or None,
                whisperTranscript=whisper_text,
                visionSlides=vision_text,
            ),
        )
    if whisper_text:
        combined = compose_multimodal_text(caption=caption or None, whisper_transcript=whisper_text)
        return info.result(
            combined or whisper_text,
            "whisper",
            signals=SignalChannels(caption=caption or None, whisperTranscript=whisper_text),
        )
    if vision_text:
        combined = compose_multimodal_text(caption=caption or None, vision_slides=vision_text)
        return info.result(
            combined or vision_text,
            "vision",
            signals=SignalChannels(caption=caption or None, visionSlides=vision_text),
        )
    return info.result(
        "",
        "metadata_only",
        " | ".join(info.errors) or "Không bóc tách được âm thanh hoặc hình ảnh.",
    )


async def _gather_hybrid_tasks(
    url: str,
    tmp_dir: str,
    settings: Settings,
    info: _MediaInfo,
    slide_urls: list[str],
    need_whisper: bool,
    need_video_vision: bool,
    has_vision: bool,
) -> tuple[str, str]:
    shared_video_path = None
    if need_whisper and need_video_vision:
        try:
            shared_video_path = await asyncio.wait_for(
                media.acquire_shared_video_file(url, tmp_dir, settings, media_url=info.media_url),
                timeout=MEDIA_TIER_TIMEOUT_SECONDS,
            )
        except Exception as exc:
            info.errors.append(f"Download: {exc}")

    tasks: dict[str, asyncio.Task[str]] = {}
    if need_whisper:
        tasks["whisper"] = asyncio.create_task(
            asyncio.wait_for(
                media.transcribe_audio_with_whisper(
                    url,
                    tmp_dir,
                    settings,
                    duration=info.duration,
                    media_url=info.media_url,
                    local_media_path=shared_video_path,
                ),
                timeout=MEDIA_TIER_TIMEOUT_SECONDS,
            )
        )
    if slide_urls and not has_vision:
        tasks["vision"] = asyncio.create_task(
            asyncio.wait_for(
                media.extract_photo_post_with_vision(slide_urls, tmp_dir, settings),
                timeout=MEDIA_TIER_TIMEOUT_SECONDS,
            )
        )
    elif need_video_vision:
        tasks["vision"] = asyncio.create_task(
            asyncio.wait_for(
                media.extract_slides_with_vision(
                    url,
                    tmp_dir,
                    settings,
                    duration=info.duration,
                    media_url=info.media_url,
                    local_media_path=shared_video_path,
                ),
                timeout=MEDIA_TIER_TIMEOUT_SECONDS,
            )
        )

    got_whisper = ""
    got_vision = ""
    if tasks:
        results = await asyncio.gather(*tasks.values(), return_exceptions=True)
        for key, outcome in zip(tasks.keys(), results, strict=False):
            if isinstance(outcome, BaseException):
                info.errors.append(f"{key.capitalize()}: {outcome}")
            elif isinstance(outcome, str) and outcome.strip():
                if key == "whisper":
                    got_whisper = outcome.strip()
                else:
                    got_vision = outcome.strip()
    return got_whisper, got_vision


async def _run_targeted_video_pass(
    url: str,
    lookup_url: str,
    is_photo_url: bool,
    job: ClaimedJob,
    settings: Settings,
    info: _MediaInfo,
) -> ExtractionResult:
    analysis_mode = job.analysisPass or "default"
    existing = job.existingSignals
    caption = (info.description or "").strip() or (
        (existing.caption or "").strip() if existing else ""
    )
    cached_whisper = (existing.whisperTranscript or "").strip() if existing else ""
    cached_vision = (existing.visionSlides or "").strip() if existing else ""

    if analysis_mode == "whisper":
        return await _run_whisper_video_pass(
            url, job.jobId, settings, info, caption, cached_whisper
        )
    if analysis_mode == "vision":
        return await _run_vision_video_pass(
            url, lookup_url, is_photo_url, job, settings, info, caption, cached_vision
        )

    slide_urls: list[str] = []
    if not cached_vision and job.platform == "tiktok":
        slide_urls = await tiktok.detect_tiktok_slide_urls(url, lookup_url, settings)

    is_pure_photo = bool(slide_urls and (is_photo_url or info.is_audio_only))
    need_whisper = not cached_whisper and not is_pure_photo
    need_video_vision = not cached_vision and not slide_urls

    tmp_dir = tempfile.mkdtemp(prefix=f"news-{job.jobId}-")
    try:
        got_whisper, got_vision = await _gather_hybrid_tasks(
            url,
            tmp_dir,
            settings,
            info,
            slide_urls,
            need_whisper,
            need_video_vision,
            bool(cached_vision),
        )
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    return _format_hybrid_outcome(
        info,
        caption,
        cached_whisper or got_whisper,
        cached_vision or got_vision,
    )


def _apply_feed_fallback(result: ExtractionResult, job: ClaimedJob) -> ExtractionResult:
    if (not result.text.strip() or result.method == "metadata_only") and (job.feedFallbackText or "").strip():
        fallback = (job.feedFallbackText or "").strip()
        if len(fallback) >= 40:
            return ExtractionResult(
                text=fallback,
                method="description",
                title=result.title,
                author=result.author,
                thumbnail_url=result.thumbnail_url,
                published_at=result.published_at,
                signals=SignalChannels(caption=fallback),
            )
    return result


async def _extract_article_family(url: str, settings: Settings) -> ExtractionResult:
    for specialized in (
        github.extract_github(url, settings),
        pdf_arxiv.extract_pdf_or_arxiv(url, settings),
        x_twitter.extract_x_twitter(url),
    ):
        res = await specialized
        if res is not None and (res.text.strip() or res.method != "metadata_only"):
            return res
    return await article.extract_article(url)


async def extract_content(job: ClaimedJob, settings: Settings) -> ExtractionResult:
    url = job.canonicalUrl

    if job.platform in {"article", "rss"}:
        res = await _extract_article_family(url, settings)
        if res.text.strip() and res.signals is None:
            res.signals = SignalChannels(articleOrCaptions=res.text.strip())
        return _apply_feed_fallback(res, job)

    if job.platform == "facebook" and not facebook.is_facebook_video_url(url):
        res = await facebook.extract_facebook_post(
            url=url,
            job_id=job.jobId,
            settings=settings,
            analysis_pass=job.analysisPass,
            existing_signals=job.existingSignals,
        )
        return _apply_feed_fallback(res, job)

    photo_video_url = tiktok.photo_url_to_video_url(url) if job.platform == "tiktok" else None
    lookup_url = photo_video_url or url
    info, early = await _load_media_info(
        url, lookup_url, photo_video_url is not None, job, settings
    )
    if job.analysisPass in {"whisper", "vision", "hybrid"}:
        res = await _run_targeted_video_pass(
            url, lookup_url, photo_video_url is not None, job, settings, info
        )
        return _apply_feed_fallback(res, job)
    if early is not None:
        return _apply_feed_fallback(early, job)

    if not job.forceDeep and is_substantive_description(
        info.description, settings.min_description_chars
    ):
        desc = info.description.strip()
        return info.result(desc, "description", signals=SignalChannels(caption=desc))

    if job.skipHeavyMedia:
        res = info.result(
            "",
            "metadata_only",
            "[AWAITING_ANALYSIS] Bỏ qua xử lý video/ảnh nặng cho nguồn cron (chỉ chạy khi Đọc sâu).",
        )
        return _apply_feed_fallback(res, job)

    if job.platform == "tiktok" and (photo_video_url is not None or info.is_audio_only):
        res = await _extract_tiktok_photo_post(url, lookup_url, job.jobId, settings, info)
        return _apply_feed_fallback(res, job)

    res = await _extract_video_tiers(
        url=url,
        job_id=job.jobId,
        settings=settings,
        title=info.title,
        author=info.author,
        thumbnail_url=info.thumbnail_url,
        published_at=info.published_at,
        errors=info.errors,
        duration=info.duration,
        media_url=info.media_url,
    )
    return _apply_feed_fallback(res, job)
