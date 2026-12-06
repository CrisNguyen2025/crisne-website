from __future__ import annotations

import asyncio
from datetime import UTC, datetime
import logging
from typing import Any
from urllib.parse import urlparse

import httpx
import yt_dlp

from news_worker.client import NextJsJobClient
from news_worker.config import Settings
from news_worker.extractors import tiktok
from news_worker.schemas import (
    ClaimedDiscoveryJob,
    DiscoveredItemPayload,
    DiscoveryCompleteFailedPayload,
    DiscoveryCompleteReadyPayload,
)
from news_worker.ssrf import assert_public_url, assert_public_url_async

log = logging.getLogger(__name__)

DISCOVERY_SOCKET_TIMEOUT_SECONDS = 20
DISCOVERY_WALL_TIMEOUT_SECONDS = 45.0


def _format_entry_published_at(entry: dict[str, Any]) -> str | None:
    ts = entry.get("timestamp")
    if isinstance(ts, (int, float)) and ts > 0:
        return datetime.fromtimestamp(ts, tz=UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    raw_date = entry.get("upload_date")
    if isinstance(raw_date, str) and len(raw_date) == 8 and raw_date.isdigit():
        return f"{raw_date[:4]}-{raw_date[4:6]}-{raw_date[6:8]}T00:00:00Z"
    return None


def _resolve_tiktok_entry_url(entry: dict[str, Any], handle: str | None) -> str | None:
    for key in ("webpage_url", "url", "original_url"):
        raw = str(entry.get(key) or "").strip()
        if raw.startswith("http://") or raw.startswith("https://"):
            return raw
    item_id = str(entry.get("id") or "").strip()
    if item_id.isdigit() and handle:
        return f"https://www.tiktok.com/{handle}/video/{item_id}"
    return None


def _extract_tiktok_profile_sync(
    profile_url: str,
    max_items: int,
    settings: Settings,
) -> list[dict[str, Any]]:
    assert_public_url(profile_url)
    cap = max(1, min(max_items, 10))
    ydl_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "no_color": True,
        "extract_flat": True,
        "skip_download": True,
        "playlistend": cap,
        "socket_timeout": DISCOVERY_SOCKET_TIMEOUT_SECONDS,
    }
    proxy_url = settings.media_proxy_url.strip()
    if proxy_url:
        ydl_opts["proxy"] = proxy_url

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(profile_url, download=False) or {}
    raw_entries = info.get("entries") or []
    if not isinstance(raw_entries, list):
        raw_entries = list(raw_entries)
    return [e for e in raw_entries[:cap] if isinstance(e, dict)]


async def discover_tiktok_profile(
    profile_url: str,
    max_items: int,
    settings: Settings,
) -> list[DiscoveredItemPayload]:
    await assert_public_url_async(profile_url)
    parsed_profile = urlparse(profile_url)
    parts = [p for p in parsed_profile.path.split("/") if p]
    handle = parts[0] if parts and parts[0].startswith("@") else None

    entries = await asyncio.wait_for(
        asyncio.to_thread(_extract_tiktok_profile_sync, profile_url, max_items, settings),
        timeout=DISCOVERY_WALL_TIMEOUT_SECONDS,
    )

    discovered: list[DiscoveredItemPayload] = []
    seen_urls: set[str] = set()
    for entry in entries:
        candidate_url = _resolve_tiktok_entry_url(entry, handle)
        if not candidate_url or candidate_url in seen_urls:
            continue
        try:
            await assert_public_url_async(candidate_url)
        except Exception:  # noqa: S112 -- ignore invalid/private URLs in profile feed
            continue
        seen_urls.add(candidate_url)
        title = str(entry.get("title") or entry.get("description") or "").strip() or None
        desc = str(entry.get("description") or "").strip() or None
        discovered.append(
            DiscoveredItemPayload(
                url=candidate_url,
                title=title,
                publishedAt=_format_entry_published_at(entry),
                description=desc,
            )
        )
    return discovered[: max(1, min(max_items, 10))]


async def process_discovery_job(
    job: ClaimedDiscoveryJob,
    client: NextJsJobClient,
    settings: Settings,
) -> str:
    try:
        items = await discover_tiktok_profile(job.targetUrl, job.maxItems, settings)
        await client.complete_discovery_job(
            job.jobId,
            DiscoveryCompleteReadyPayload(attempt=job.attempts, items=items),
        )
        return "ready"
    except Exception as exc:
        if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 409:
            return "stale"
        formatted = tiktok.format_blocked_error(exc)
        retryable = not tiktok.is_permanent_media_block_error(exc)
        try:
            await client.complete_discovery_job(
                job.jobId,
                DiscoveryCompleteFailedPayload(
                    attempt=job.attempts,
                    error=formatted[:500] or "Lỗi quét danh sách video TikTok.",
                    retryable=retryable,
                ),
            )
        except Exception as report_exc:
            log.warning("Failed to report discovery job %s failure: %s", job.jobId, report_exc)
        return "failed"
