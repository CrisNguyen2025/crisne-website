from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from news_worker.config import Settings
from news_worker.extractors import discovery
from news_worker.schemas import ClaimedDiscoveryJob


def _settings() -> Settings:
    return Settings(
        nextjs_base_url="http://localhost:3000",
        ingest_worker_secret="secret",
        llm_api_key="test-key",
    )


@pytest.mark.asyncio
async def test_discover_github_releases_filters_prereleases_and_drafts() -> None:
    releases_json: list[dict[str, Any]] = [
        {
            "html_url": "https://github.com/vercel/next.js/releases/tag/v16.3.0-canary.1",
            "name": "v16.3.0-canary.1",
            "prerelease": True,
            "draft": False,
        },
        {
            "html_url": "https://github.com/vercel/next.js/releases/tag/v16.2.0",
            "name": "Next.js 16.2",
            "published_at": "2026-11-25T10:00:00Z",
            "body": "Stable release notes",
            "prerelease": False,
            "draft": False,
        },
    ]

    mock_resp = httpx.Response(
        200,
        json=releases_json,
        request=httpx.Request("GET", "https://api.github.com/repos/vercel/next.js/releases"),
    )

    with (
        patch.object(discovery, "assert_public_url_async", new=AsyncMock()),
        patch("httpx.AsyncClient.get", new=AsyncMock(return_value=mock_resp)),
    ):
        items = await discovery.discover_github_releases(
            "https://github.com/vercel/next.js/releases",
            max_items=5,
        )

    assert len(items) == 1
    assert items[0].url == "https://github.com/vercel/next.js/releases/tag/v16.2.0"
    assert items[0].title == "Next.js 16.2"
    assert items[0].description == "Stable release notes"


@pytest.mark.asyncio
async def test_discover_github_releases_atom_fallback_on_rate_limit() -> None:
    atom_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <title>v2.5.0 Stable</title>
        <link rel="alternate" href="https://github.com/langchain-ai/langgraph/releases/tag/v2.5.0"/>
        <updated>2026-12-01T00:00:00Z</updated>
        <content type="html">&lt;p&gt;Added durable checkpointing.&lt;/p&gt;</content>
      </entry>
    </feed>
    """
    resp_403 = httpx.Response(
        403,
        text="rate limit",
        request=httpx.Request("GET", "https://api.github.com/repos/langchain-ai/langgraph/releases"),
    )
    resp_atom = httpx.Response(
        200,
        text=atom_xml,
        request=httpx.Request("GET", "https://github.com/langchain-ai/langgraph/releases.atom"),
    )

    with (
        patch.object(discovery, "assert_public_url_async", new=AsyncMock()),
        patch("httpx.AsyncClient.get", new=AsyncMock(side_effect=[resp_403, resp_atom])),
    ):
        items = await discovery.discover_github_releases(
            "https://github.com/langchain-ai/langgraph",
            max_items=5,
        )

    assert len(items) == 1
    assert items[0].url == "https://github.com/langchain-ai/langgraph/releases/tag/v2.5.0"
    assert items[0].title == "v2.5.0 Stable"
    assert items[0].description == "Added durable checkpointing."


@pytest.mark.asyncio
async def test_discover_youtube_channel_normalizes_videos_path() -> None:
    fake_entries = [
        {
            "id": "dQw4w9WgXcQ",
            "title": "Deep Dive into Hybrid RAG",
            "upload_date": "20261128",
            "description": "Vector + FTS5 walkthrough",
        }
    ]
    sync_mock = MagicMock(return_value=fake_entries)
    with (
        patch.object(discovery, "assert_public_url_async", new=AsyncMock()),
        patch.object(discovery, "_extract_tiktok_profile_sync", sync_mock),
    ):
        items = await discovery.discover_youtube_channel(
            "https://www.youtube.com/@aiengineering",
            max_items=3,
            settings=_settings(),
        )

    sync_mock.assert_called_once()
    assert sync_mock.call_args[0][0] == "https://www.youtube.com/@aiengineering/videos"
    assert len(items) == 1
    assert items[0].url == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    assert items[0].publishedAt == "2026-11-28T00:00:00Z"


@pytest.mark.asyncio
async def test_discover_web_changelog_extracts_same_host_articles_and_skips_nav() -> None:
    html_page = """
    <html><body>
      <a href="/pricing">Pricing</a>
      <a href="/login">Sign in</a>
      <a href="/changelog/2026-12-agent-sdk">Agent SDK v2 Released</a>
      <a href="https://evil.example.com/changelog/phish">External Link</a>
      <a href="/changelog/2026-11-prompt-caching">Prompt Caching GA</a>
    </body></html>
    """
    resp = httpx.Response(
        200,
        text=html_page,
        request=httpx.Request("GET", "https://anthropic.com/changelog"),
    )
    with (
        patch.object(discovery, "assert_public_url_async", new=AsyncMock()),
        patch("httpx.AsyncClient.get", new=AsyncMock(return_value=resp)),
    ):
        items = await discovery.discover_web_changelog(
            "https://anthropic.com/changelog",
            max_items=5,
        )

    assert [i.url for i in items] == [
        "https://anthropic.com/changelog/2026-12-agent-sdk",
        "https://anthropic.com/changelog/2026-11-prompt-caching",
    ]
    assert items[0].title == "Agent SDK v2 Released"


@pytest.mark.asyncio
async def test_process_discovery_job_dispatches_all_source_types() -> None:
    client = MagicMock()
    client.complete_discovery_job = AsyncMock()
    job = ClaimedDiscoveryJob(
        jobId="job-gh-1",
        sourceId="src-1",
        sourceName="Next.js Releases",
        sourceType="github_release",
        targetUrl="https://github.com/vercel/next.js/releases",
        maxItems=3,
    )
    with patch.object(discovery, "discover_github_releases", new=AsyncMock(return_value=[])) as gh_mock:
        outcome = await discovery.process_discovery_job(job, client, _settings())

    assert outcome == "ready"
    gh_mock.assert_awaited_once_with("https://github.com/vercel/next.js/releases", 3)
    client.complete_discovery_job.assert_awaited_once()


@pytest.mark.asyncio
async def test_discover_tiktok_profile_adds_pinned_buffer_and_snowflake_fallback() -> None:
    fake_entries = [
        {
            "id": "7718460272641379604",
            "title": "Cloudflare Git engine in TS",
            "description": "Full technical breakdown",
            # No timestamp / upload_date -> must decode from Snowflake ID
        },
        {
            "id": "7718321356990942482",
            "title": "Claude Code tests",
            "timestamp": 1797061746,
            "description": "E2E and property tests",
        },
    ]
    sync_mock = MagicMock(return_value=fake_entries)
    with (
        patch.object(discovery, "assert_public_url_async", new=AsyncMock()),
        patch.object(discovery, "_extract_tiktok_profile_sync", sync_mock),
    ):
        items = await discovery.discover_tiktok_profile(
            "https://www.tiktok.com/@trihuynh.dev2026",
            max_items=5,
            settings=_settings(),
        )

    sync_mock.assert_called_once()
    # max_items=5 + 3 pinned buffer = 8
    assert sync_mock.call_args[0][1] == 8
    assert len(items) == 2
    assert items[0].url == "https://www.tiktok.com/@trihuynh.dev2026/video/7718460272641379604"
    assert items[0].publishedAt == "2026-12-12T16:47:53Z"
    assert items[1].publishedAt == "2026-12-12T07:49:06Z"
