from __future__ import annotations

from unittest.mock import AsyncMock, patch

import httpx
import pytest

from news_worker.extractors import discovery


@pytest.mark.asyncio
async def test_discover_web_changelog_filters_chrome_and_extracts_dates() -> None:
    html_body = """<!doctype html>
    <html>
      <head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Blog",
            "blogPost": [
              {
                "@type": "BlogPosting",
                "headline": "Next.js 16.2",
                "url": "https://example.dev/blog/nextjs-16-2",
                "datePublished": "2026-12-10T09:30:00Z"
              }
            ]
          }
        </script>
      </head>
      <body>
        <header>
          <nav>
            <a href="/blog/nav-banner-announcement">Nav Link Ignored</a>
          </nav>
        </header>
        <main>
          <article>
            <time datetime="2026-12-12T08:00:00Z">Dec 12</time>
            <a href="/changelog/release-2026-12">December Changelog Release</a>
          </article>
          <article>
            <a href="/blog/nextjs-16-2">Next.js 16.2</a>
          </article>
          <article>
            <a href="/posts/2026/11/typed-routes-deep-dive">Typed Routes Deep Dive</a>
          </article>
        </main>
        <footer>
          <a href="/blog/footer-archive">Footer Archive Ignored</a>
        </footer>
      </body>
    </html>
    """

    mock_resp = httpx.Response(
        200,
        text=html_body,
        request=httpx.Request("GET", "https://example.dev/changelog"),
    )

    with (
        patch.object(discovery, "assert_public_url_async", new=AsyncMock()),
        patch("httpx.AsyncClient.get", new=AsyncMock(return_value=mock_resp)),
    ):
        items = await discovery.discover_web_changelog(
            "https://example.dev/changelog",
            max_items=10,
        )

    urls = [item.url for item in items]
    assert "https://example.dev/blog/nav-banner-announcement" not in urls
    assert "https://example.dev/blog/footer-archive" not in urls

    by_url = {item.url: item for item in items}
    assert by_url["https://example.dev/changelog/release-2026-12"].publishedAt == "2026-12-12T08:00:00Z"
    assert by_url["https://example.dev/blog/nextjs-16-2"].publishedAt == "2026-12-10T09:30:00Z"
    assert by_url["https://example.dev/posts/2026/11/typed-routes-deep-dive"].publishedAt == "2026-11-01T00:00:00Z"
