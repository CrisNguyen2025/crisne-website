from __future__ import annotations

import asyncio
import re
from urllib.parse import urljoin

import httpx
import trafilatura

from news_worker.extractors.base import ExtractionResult
from news_worker.ssrf import assert_public_url_async


MAX_HTML_BYTES = 5 * 1024 * 1024
MAX_REDIRECTS = 5
ALLOWED_HTML_CONTENT_TYPES = {
    "",
    "text/html",
    "application/xhtml+xml",
    "text/plain",
    "text/markdown",
    "text/x-markdown",
    "application/xml",
    "text/xml",
}


async def _read_body_with_limit(response: httpx.Response) -> tuple[str, str]:
    content_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type not in ALLOWED_HTML_CONTENT_TYPES:
        raise ValueError(f"Unsupported content-type for article: {content_type}")

    declared_length = response.headers.get("content-length")
    if declared_length:
        try:
            if int(declared_length) > MAX_HTML_BYTES:
                raise ValueError("Article exceeds 5MB size limit")
        except ValueError as exc:
            if "5MB" in str(exc):
                raise

    chunks: list[bytes] = []
    received = 0
    async for chunk in response.aiter_bytes():
        received += len(chunk)
        if received > MAX_HTML_BYTES:
            raise ValueError("Article exceeds 5MB size limit")
        chunks.append(chunk)

    encoding = response.encoding or "utf-8"
    return b"".join(chunks).decode(encoding, errors="replace"), content_type


async def _safe_fetch_article(url: str) -> tuple[str, str, str]:
    current = url
    async with httpx.AsyncClient(
        timeout=15.0,
        follow_redirects=False,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; CrisneNewsBot/1.0; +https://crisne.blog)",
            # Prefer text/markdown (e.g. Cloudflare / llms.txt markdown negotiation), fall back to HTML
            "Accept": "text/markdown, text/html;q=0.9, application/xhtml+xml;q=0.8, */*;q=0.7",
        },
    ) as client:
        for _ in range(MAX_REDIRECTS + 1):
            await assert_public_url_async(current)
            async with client.stream("GET", current) as response:
                if 300 <= response.status_code < 400:
                    location = response.headers.get("location")
                    if not location:
                        break
                    current = urljoin(current, location)
                    continue
                response.raise_for_status()
                body, content_type = await _read_body_with_limit(response)
                return body, current, content_type
    raise RuntimeError("Too many redirects while fetching article")


def _extract_markdown(markdown: str) -> ExtractionResult:
    cleaned = markdown.strip()
    if not cleaned:
        return ExtractionResult(
            text="",
            method="metadata_only",
            error="Nội dung Markdown trả về trống.",
        )
    title_match = re.search(r"^\s*#\s+(.+)$", cleaned, flags=re.MULTILINE)
    title = title_match.group(1).strip()[:240] if title_match else None
    return ExtractionResult(
        text=cleaned,
        method="article",
        title=title,
    )


def _extract_sync(html: str, final_url: str) -> ExtractionResult:
    extracted = trafilatura.extract(
        html,
        url=final_url,
        include_comments=False,
        include_tables=True,
        favor_precision=True,
    )
    meta = trafilatura.extract_metadata(html, default_url=final_url)

    title = meta.title if meta and meta.title else None
    author = meta.author if meta and meta.author else None
    thumbnail_url = meta.image if meta and meta.image else None
    published_at = meta.date if meta and meta.date else None

    if extracted and extracted.strip():
        return ExtractionResult(
            text=extracted.strip(),
            method="article",
            title=title,
            author=author,
            thumbnail_url=thumbnail_url,
            published_at=published_at,
        )

    return ExtractionResult(
        text="",
        method="metadata_only",
        title=title,
        author=author,
        thumbnail_url=thumbnail_url,
        published_at=published_at,
        error="Không trích xuất được nội dung chính từ bài viết.",
    )


async def extract_article(url: str) -> ExtractionResult:
    try:
        body, final_url, content_type = await _safe_fetch_article(url)
        if content_type in {"text/markdown", "text/x-markdown"}:
            return _extract_markdown(body)
        return await asyncio.to_thread(_extract_sync, body, final_url)
    except Exception as exc:
        return ExtractionResult(
            text="",
            method="metadata_only",
            error=f"Lỗi tải bài viết: {exc}",
        )
