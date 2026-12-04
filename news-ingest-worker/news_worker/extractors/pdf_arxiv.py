from __future__ import annotations

import asyncio
import html
import logging
import re
from urllib.parse import urlparse

import httpx
from google import genai
from google.genai import types

from news_worker.config import Settings
from news_worker.extractors.base import ExtractionResult
from news_worker.ssrf import assert_public_url_async

log = logging.getLogger(__name__)

_ARXIV_RE = re.compile(r"^/(?:abs|pdf)/(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+/\d{7}(?:v\d+)?)(?:\.pdf)?/?$")
_ENTRY_RE = re.compile(r"<entry\b[^>]*>(.*?)</entry>", re.DOTALL | re.IGNORECASE)
_AUTHOR_NAME_RE = re.compile(r"<author\b[^>]*>.*?<name\b[^>]*>(.*?)</name>.*?</author>", re.DOTALL | re.IGNORECASE)
MAX_PDF_BYTES = 10 * 1024 * 1024


def extract_arxiv_id(url: str) -> str | None:
    parsed = urlparse(url)
    host = parsed.netloc.lower().removeprefix("www.")
    if host != "arxiv.org":
        return None
    match = _ARXIV_RE.match(parsed.path)
    return match.group(1) if match else None


def is_pdf_url(url: str) -> bool:
    parsed = urlparse(url)
    return parsed.path.lower().endswith(".pdf")


def _extract_atom_tag(entry_xml: str, tag: str) -> str | None:
    match = re.search(rf"<{tag}\b[^>]*>(.*?)</{tag}>", entry_xml, re.DOTALL | re.IGNORECASE)
    if not match:
        return None
    cleaned = html.unescape(re.sub(r"<[^>]+>", " ", match.group(1)))
    collapsed = " ".join(cleaned.split())
    return collapsed or None


def _parse_arxiv_atom(xml_text: str, arxiv_id: str) -> ExtractionResult | None:
    if "<!ENTITY" in xml_text.upper():
        return None
    entry_match = _ENTRY_RE.search(xml_text)
    if not entry_match:
        return None
    entry_xml = entry_match.group(1)
    title = _extract_atom_tag(entry_xml, "title")
    abstract = _extract_atom_tag(entry_xml, "summary") or ""
    if not abstract:
        return None

    authors = [
        " ".join(html.unescape(name).split())
        for name in _AUTHOR_NAME_RE.findall(entry_xml)
        if html.unescape(name).strip()
    ]
    published_at = _extract_atom_tag(entry_xml, "published")
    text = f"arXiv:{arxiv_id}\nTitle: {title or ''}\nAuthors: {', '.join(authors[:6])}\n\nAbstract:\n{abstract}"
    return ExtractionResult(
        text=text.strip(),
        method="article",
        title=title,
        author=", ".join(authors[:3]) or None,
        published_at=published_at,
    )


def _extract_pdf_bytes_sync(pdf_bytes: bytes, settings: Settings, api_key: str) -> str:
    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=settings.llm_model,
        contents=[
            types.Part.from_bytes(data=pdf_bytes, mime_type="application/pdf"),
            "Extract the main technical content, title, key findings, numbers, and structure of this PDF as plain markdown text.",
        ],
    )
    return (getattr(response, "text", None) or "").strip()


async def _fetch_arxiv_abstract(arxiv_id: str) -> ExtractionResult | None:
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.get(
                "https://export.arxiv.org/api/query",
                params={"id_list": arxiv_id},
                headers={"User-Agent": "CrisneNewsBot/1.0 (+https://crisne.blog)"},
            )
            res.raise_for_status()
            return _parse_arxiv_atom(res.text, arxiv_id)
    except Exception as exc:
        log.debug("arXiv Atom metadata fetch failed for %s: %s", arxiv_id, exc)
        return None


async def _download_pdf_bytes(pdf_url: str) -> bytes | ExtractionResult:
    await assert_public_url_async(pdf_url)
    async with (
        httpx.AsyncClient(timeout=20.0, follow_redirects=False) as client,
        client.stream(
            "GET",
            pdf_url,
            headers={"User-Agent": "CrisneNewsBot/1.0 (+https://crisne.blog)"},
        ) as response,
    ):
        response.raise_for_status()
        chunks: list[bytes] = []
        total = 0
        async for chunk in response.aiter_bytes():
            total += len(chunk)
            if total > MAX_PDF_BYTES:
                return ExtractionResult(
                    text="",
                    method="metadata_only",
                    error="File PDF vượt quá giới hạn 10MB.",
                )
            chunks.append(chunk)
        return b"".join(chunks)


async def extract_pdf_or_arxiv(url: str, settings: Settings) -> ExtractionResult | None:
    arxiv_id = extract_arxiv_id(url)
    if arxiv_id:
        parsed = await _fetch_arxiv_abstract(arxiv_id)
        if parsed is not None:
            return parsed

    if not is_pdf_url(url) and not arxiv_id:
        return None

    pdf_url = f"https://arxiv.org/pdf/{arxiv_id}.pdf" if arxiv_id else url
    gemini_keys = settings.get_gemini_keys()
    if not gemini_keys:
        return None

    try:
        downloaded = await _download_pdf_bytes(pdf_url)
        if isinstance(downloaded, ExtractionResult):
            return downloaded
        for key in gemini_keys:
            try:
                text = await asyncio.to_thread(_extract_pdf_bytes_sync, downloaded, settings, key)
                if text:
                    return ExtractionResult(text=text, method="article")
            except Exception as exc:
                log.debug("Gemini PDF extraction failed for %s: %s", pdf_url, exc)
    except Exception as exc:
        return ExtractionResult(
            text="",
            method="metadata_only",
            error=f"Lỗi đọc PDF: {exc}",
        )
    return None
