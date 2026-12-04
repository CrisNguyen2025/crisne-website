from __future__ import annotations

import asyncio
import re
import xml.etree.ElementTree as ET
from urllib.parse import urlparse

import httpx
from google import genai
from google.genai import types

from news_worker.config import Settings
from news_worker.extractors.base import ExtractionResult
from news_worker.ssrf import assert_public_url_async

_ARXIV_RE = re.compile(r"^/(?:abs|pdf)/(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+/\d{7}(?:v\d+)?)(?:\.pdf)?/?$")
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


def _parse_arxiv_atom(xml_text: str, arxiv_id: str) -> ExtractionResult | None:
    if "<!ENTITY" in xml_text.upper():
        return None
    root = ET.fromstring(xml_text)
    ns = {"atom": "http://www.w3.org/2005/Atom"}
    entry = root.find("atom:entry", ns)
    if entry is None:
        return None

    title_el = entry.find("atom:title", ns)
    summary_el = entry.find("atom:summary", ns)
    published_el = entry.find("atom:published", ns)
    authors = [
        (a.find("atom:name", ns).text or "").strip()
        for a in entry.findall("atom:author", ns)
        if a.find("atom:name", ns) is not None and (a.find("atom:name", ns).text or "").strip()
    ]
    title = " ".join((title_el.text or "").split()) if title_el is not None else None
    abstract = " ".join((summary_el.text or "").split()) if summary_el is not None else ""
    if not abstract:
        return None

    text = f"arXiv:{arxiv_id}\nTitle: {title or ''}\nAuthors: {', '.join(authors[:6])}\n\nAbstract:\n{abstract}"
    return ExtractionResult(
        text=text.strip(),
        method="article",
        title=title,
        author=", ".join(authors[:3]) or None,
        published_at=(published_el.text or "").strip() if published_el is not None else None,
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


async def extract_pdf_or_arxiv(url: str, settings: Settings) -> ExtractionResult | None:
    arxiv_id = extract_arxiv_id(url)
    if arxiv_id:
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                res = await client.get(
                    "https://export.arxiv.org/api/query",
                    params={"id_list": arxiv_id},
                    headers={"User-Agent": "CrisneNewsBot/1.0 (+https://crisne.blog)"},
                )
                res.raise_for_status()
                parsed = _parse_arxiv_atom(res.text, arxiv_id)
                if parsed is not None:
                    return parsed
        except Exception:
            pass

    if not is_pdf_url(url) and not arxiv_id:
        return None

    pdf_url = f"https://arxiv.org/pdf/{arxiv_id}.pdf" if arxiv_id else url
    gemini_keys = settings.get_gemini_keys()
    if not gemini_keys:
        return None

    try:
        await assert_public_url_async(pdf_url)
        async with httpx.AsyncClient(timeout=20.0, follow_redirects=False) as client:
            async with client.stream(
                "GET",
                pdf_url,
                headers={"User-Agent": "CrisneNewsBot/1.0 (+https://crisne.blog)"},
            ) as response:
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
                pdf_bytes = b"".join(chunks)

        for key in gemini_keys:
            try:
                text = await asyncio.to_thread(_extract_pdf_bytes_sync, pdf_bytes, settings, key)
                if text:
                    return ExtractionResult(text=text, method="article")
            except Exception:
                continue
    except Exception as exc:
        return ExtractionResult(
            text="",
            method="metadata_only",
            error=f"Lỗi đọc PDF: {exc}",
        )
    return None
