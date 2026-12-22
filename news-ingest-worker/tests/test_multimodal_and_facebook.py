from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from news_worker.config import Settings
from news_worker.extractors import discovery, facebook, media, pipeline, tiktok
from news_worker.schemas import ClaimedDiscoveryJob, ClaimedJob, SignalChannels


def make_settings() -> Settings:
    return Settings(
        gemini_api_key="test-gemini",
        groq_api_key="test-groq",
        min_description_chars=300,
        min_transcript_words=20,
    )


async def test_tiktok_hybrid_pass_downloads_video_once_and_fuses_whisper_and_vision(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        tiktok,
        "fetch_tiktok_oembed",
        AsyncMock(return_value={"title": "Hybrid Clip", "author": "@dev", "thumbnail_url": None}),
    )
    monkeypatch.setattr(
        media,
        "fetch_video_metadata",
        AsyncMock(
            return_value={
                "title": "Hybrid Clip",
                "author": "@dev",
                "description": "3 flags cần nhớ",
                "duration": 35,
                "is_audio_only": False,
            }
        ),
    )
    monkeypatch.setattr(tiktok, "detect_tiktok_slide_urls", AsyncMock(return_value=[]))

    shared_acquire = AsyncMock(return_value=Path("/tmp/shared_video.mp4"))
    whisper_mock = AsyncMock(return_value="Giải thích miệng về cách giảm 50% độ trễ truy vấn.")
    vision_mock = AsyncMock(return_value="Slide 1: PRAGMA synchronous = NORMAL; journal_mode = WAL")
    monkeypatch.setattr(media, "acquire_shared_video_file", shared_acquire)
    monkeypatch.setattr(media, "transcribe_audio_with_whisper", whisper_mock)
    monkeypatch.setattr(media, "extract_slides_with_vision", vision_mock)

    job = ClaimedJob(
        jobId="job-hybrid-1",
        newsItemId="item-hybrid-1",
        analysisPass="hybrid",
        sourceUrl="https://www.tiktok.com/@dev/video/555",
        canonicalUrl="https://tiktok.com/@dev/video/555",
        domain="tiktok.com",
        platform="tiktok",
        origin="manual",
        forceDeep=True,
    )
    res = await pipeline.extract_content(job, make_settings())

    assert res.method == "hybrid"
    shared_acquire.assert_awaited_once()
    assert whisper_mock.await_args.kwargs["local_media_path"] == Path("/tmp/shared_video.mp4")
    assert vision_mock.await_args.kwargs["local_media_path"] == Path("/tmp/shared_video.mp4")
    assert "[AUDIO TRANSCRIPT]:" in res.text
    assert "[VISUAL SLIDES / SCREEN]:" in res.text
    assert res.signals is not None
    assert res.signals.whisperTranscript is not None
    assert res.signals.visionSlides is not None


async def test_hybrid_pass_reuses_existing_whisper_signal_without_retranscribing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        tiktok,
        "fetch_tiktok_oembed",
        AsyncMock(return_value={"title": "Reuse Signal", "author": "@dev", "thumbnail_url": None}),
    )
    monkeypatch.setattr(
        media,
        "fetch_video_metadata",
        AsyncMock(return_value={"description": "Caption gốc", "duration": 25}),
    )
    monkeypatch.setattr(tiktok, "detect_tiktok_slide_urls", AsyncMock(return_value=[]))
    whisper_mock = AsyncMock()
    vision_mock = AsyncMock(return_value="Code trên hình: export const runtime = 'nodejs'")
    monkeypatch.setattr(media, "transcribe_audio_with_whisper", whisper_mock)
    monkeypatch.setattr(media, "extract_slides_with_vision", vision_mock)

    job = ClaimedJob(
        jobId="job-hybrid-2",
        newsItemId="item-hybrid-2",
        analysisPass="hybrid",
        sourceUrl="https://www.tiktok.com/@dev/video/777",
        canonicalUrl="https://tiktok.com/@dev/video/777",
        domain="tiktok.com",
        platform="tiktok",
        origin="manual",
        forceDeep=True,
        existingSignals=SignalChannels(whisperTranscript="Transcript đã bóc từ lần trước."),
    )
    res = await pipeline.extract_content(job, make_settings())

    assert res.method == "hybrid"
    whisper_mock.assert_not_called()
    vision_mock.assert_awaited_once()
    assert "Transcript đã bóc từ lần trước." in res.text
    assert "export const runtime" in res.text


def test_dhash_frame_dedupe_drops_identical_frames_and_keeps_distinct(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    f1 = tmp_path / "slide_01.jpg"
    f2 = tmp_path / "slide_02.jpg"
    f3 = tmp_path / "slide_03.jpg"
    for f in (f1, f2, f3):
        f.write_bytes(b"jpg")

    # Frame 1 & 2 have identical gradient; Frame 3 has inverted gradient (Hamming distance = 64)
    grad_a = bytes([col * 20 for _ in range(8) for col in range(9)])
    grad_b = bytes([(8 - col) * 20 for _ in range(8) for col in range(9)])
    outputs = {str(f1): grad_a, str(f2): grad_a, str(f3): grad_b}

    def fake_run(cmd: list[str], **kwargs):
        frame_arg = cmd[cmd.index("-i") + 1]
        return SimpleNamespace(returncode=0, stdout=outputs[frame_arg])

    monkeypatch.setattr(media.subprocess, "run", fake_run)
    kept = media.dedupe_frames_by_dhash("/usr/bin/ffmpeg", [f1, f2, f3])
    assert kept == [f1, f3]


async def test_facebook_post_og_vision_and_login_wall_handling(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert facebook.is_facebook_video_url("https://fb.watch/xyz/") is True
    assert facebook.is_facebook_video_url("https://facebook.com/reel/123456") is True
    assert facebook.is_facebook_video_url("https://facebook.com/watch?v=123456") is True
    assert facebook.is_facebook_video_url("https://facebook.com/devpage/posts/pfbid01") is False

    parsed_wall = facebook.parse_facebook_html_meta(
        "<html><head><title>Log in or sign up to view</title></head>"
        "<body>You must log in to continue.</body></html>"
    )
    assert parsed_wall.is_login_wall is True

    monkeypatch.setattr(
        facebook,
        "fetch_facebook_og_metadata",
        AsyncMock(return_value=facebook.FacebookPostMeta(is_login_wall=True)),
    )
    wall_job = ClaimedJob(
        jobId="job-fb-wall",
        newsItemId="item-fb-wall",
        sourceUrl="https://facebook.com/dev/posts/pfbid01",
        canonicalUrl="https://facebook.com/dev/posts/pfbid01",
        domain="facebook.com",
        platform="facebook",
        origin="share",
        feedFallbackText="Nội dung bài đăng Facebook gửi kèm từ Android PWA Share dài hơn 40 ký tự.",
    )
    recovered = await pipeline.extract_content(wall_job, make_settings())
    assert recovered.method == "description"
    assert "Android PWA Share" in recovered.text

    # Vision pass on public Facebook post with og:image
    monkeypatch.setattr(
        facebook,
        "fetch_facebook_og_metadata",
        AsyncMock(
            return_value=facebook.FacebookPostMeta(
                title="Kiến trúc Queue",
                description="Sơ đồ so sánh Kafka và RabbitMQ.",
                image_urls=["https://scontent.xx.fbcdn.net/diagram.jpg"],
                is_login_wall=False,
            )
        ),
    )
    monkeypatch.setattr(
        media,
        "extract_photo_post_with_vision",
        AsyncMock(return_value="Ảnh 1: Kafka lưu log theo partition, RabbitMQ đẩy qua exchange."),
    )
    vision_job = wall_job.model_copy(update={"analysisPass": "vision", "feedFallbackText": None})
    vision_res = await pipeline.extract_content(vision_job, make_settings())
    assert vision_res.method == "vision"
    assert "Kafka lưu log" in vision_res.text


async def test_discover_tiktok_profile_flat_playlist(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(discovery, "assert_public_url_async", AsyncMock())
    monkeypatch.setattr(
        discovery,
        "_extract_tiktok_profile_sync",
        lambda url, max_items, settings: [
            {
                "id": "7700112233",
                "title": "Mẹo tối ưu SQLite WAL",
                "description": "Mẹo tối ưu SQLite WAL #sqlite",
                "timestamp": 1764547200,
            },
            {
                "webpage_url": "https://www.tiktok.com/@ai_creator/video/7700112244",
                "title": "Prompt Engineering thực chiến",
                "upload_date": "20261201",
            },
        ],
    )

    completed: list[tuple[str, object]] = []
    fake_client = SimpleNamespace(
        complete_discovery_job=AsyncMock(
            side_effect=lambda jid, payload: completed.append((jid, payload))
        )
    )
    disc_job = ClaimedDiscoveryJob(
        jobId="disc-1",
        sourceId="src-1",
        sourceName="AI Creator",
        sourceType="tiktok_profile",
        targetUrl="https://www.tiktok.com/@ai_creator",
        maxItems=5,
        attempts=1,
    )
    status = await discovery.process_discovery_job(disc_job, fake_client, make_settings())
    assert status == "ready"
    assert len(completed) == 1
    payload = completed[0][1]
    assert len(payload.items) == 2
    assert payload.items[0].url == "https://www.tiktok.com/@ai_creator/video/7700112233"


def test_facebook_truncated_description_expands_to_full_post_text() -> None:
    full = "TUYỂN DỤNG SENIOR AI ENGINEER\n\nYêu cầu kỹ năng:\n- Python, RAG, Fine-tuning 🚀"
    other = "Bài khác trong nhóm, dài hơn hẳn bài đang đọc. " * 5

    def page(description: str, *texts: str) -> str:
        body = "".join(f'"message":{{"text":{json.dumps(text)}}}' for text in texts)
        return f'<meta property="og:description" content="{description}" /><script>{{{body}}}</script>'

    truncated = "TUYỂN DỤNG SENIOR AI ENGINEER Yêu cầu..."
    expanded = facebook.parse_facebook_html_meta(page(truncated, other, full))
    assert expanded.description == (
        "TUYỂN DỤNG SENIOR AI ENGINEER Yêu cầu kỹ năng: - Python, RAG, Fine-tuning 🚀"
    )

    # No embedded text of this post: keep the short description
    assert facebook.parse_facebook_html_meta(page(truncated, other)).description == truncated
    # A complete description is left alone
    complete = "TUYỂN DỤNG SENIOR AI ENGINEER Yêu cầu"
    assert facebook.parse_facebook_html_meta(page(complete, full)).description == complete
