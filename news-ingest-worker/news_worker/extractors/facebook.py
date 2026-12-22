from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import html as html_lib
import json
import re
import shutil
import tempfile
from urllib.parse import urljoin, urlparse

import httpx

from news_worker.config import Settings
from news_worker.extractors import media
from news_worker.extractors.base import ExtractionResult, compose_multimodal_text
from news_worker.schemas import AnalysisPass, SignalChannels
from news_worker.ssrf import assert_public_url_async

MAX_FB_HTML_BYTES = 2 * 1024 * 1024
MAX_FB_REDIRECTS = 4
FB_TIMEOUT_SECONDS = 12.0
MEDIA_VISION_TIMEOUT_SECONDS = 180.0

FB_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
    ),
    "Accept": "text/html,application/xhtml+xml",
    "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
}

_VIDEO_PATH_PREFIXES = ("/reel/", "/reels/", "/watch", "/videos/", "/share/v/", "/share/r/")
_VIDEO_SEGMENT_RE = re.compile(r"/videos/\d+")
_META_TAG_RE = re.compile(
    r'<meta\s+[^>]*?(?:property|name)\s*=\s*["\'](?P<key>og:title|og:description|og:image|twitter:description)["\'][^>]*?content\s*=\s*["\'](?P<val>[^"\']*)["\'][^>]*?>'
    r'|<meta\s+[^>]*?content\s*=\s*["\'](?P<val2>[^"\']*)["\'][^>]*?(?:property|name)\s*=\s*["\'](?P<key2>og:title|og:description|og:image|twitter:description)["\'][^>]*?>',
    re.IGNORECASE,
)
_TITLE_TAG_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
# Post body embedded as JSON in the page; og:description only holds the first ~200 characters
_JSON_TEXT_RE = re.compile(r'"text":"((?:[^"\\]|\\.)*)"')
_MIN_PREFIX_CHARS = 20
_LOGIN_WALL_MARKERS = (
    "you must log in to continue",
    "log in or sign up to view",
    "/login/device-based/",
    "login/?next=",
    "đăng nhập facebook để xem",
    "bạn phải đăng nhập để tiếp tục",
)
_GENERIC_FB_TITLES = frozenset(
    {
        "facebook",
        "log into facebook",
        "log in or sign up to view",
        "đăng nhập facebook",
    }
)


@dataclass
class FacebookPostMeta:
    title: str | None = None
    description: str = ""
    image_urls: list[str] = field(default_factory=list)
    is_login_wall: bool = False


def is_facebook_video_url(url: str) -> bool:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    if host == "fb.watch":
        return True
    path_lower = parsed.path.lower()
    if any(path_lower.startswith(prefix) for prefix in _VIDEO_PATH_PREFIXES):
        return True
    return bool(_VIDEO_SEGMENT_RE.search(path_lower))


def _clean_meta_value(raw: str | None) -> str:
    if not raw:
        return ""
    unescaped = html_lib.unescape(raw)
    return re.sub(r"\s+", " ", unescaped).strip()


def _expand_truncated_description(raw_html: str, description: str) -> str:
    """Return the full post text when the page embeds one that starts with the og:description."""
    prefix = re.sub(r"\s*(?:\.{3}|…)$", "", description)
    if prefix == description or len(prefix) < _MIN_PREFIX_CHARS:
        return description
    best = description
    for match in _JSON_TEXT_RE.finditer(raw_html):
        try:
            text = _clean_meta_value(json.loads(f'"{match.group(1)}"'))
        except ValueError:
            continue
        # The page can embed other posts too: only accept the text of this one
        if text.startswith(prefix) and len(text) > len(best):
            best = text
    return best


def parse_facebook_html_meta(raw_html: str) -> FacebookPostMeta:
    meta_map: dict[str, list[str]] = {}
    for match in _META_TAG_RE.finditer(raw_html[:300_000]):
        key = (match.group("key") or match.group("key2") or "").lower()
        val = _clean_meta_value(match.group("val") or match.group("val2"))
        if key and val:
            meta_map.setdefault(key, []).append(val)

    og_titles = meta_map.get("og:title") or []
    raw_title: str | None = og_titles[0] if og_titles else None
    if not raw_title:
        title_match = _TITLE_TAG_RE.search(raw_html[:64_000])
        if title_match:
            raw_title = _clean_meta_value(title_match.group(1))
    if raw_title and raw_title.casefold() in _GENERIC_FB_TITLES:
        raw_title = None

    description = (
        (meta_map.get("og:description") or meta_map.get("twitter:description") or [""])[0]
    )
    lowered_html = raw_html[:120_000].lower()
    has_wall_marker = any(marker in lowered_html for marker in _LOGIN_WALL_MARKERS)
    is_login_wall = has_wall_marker and len(description) < 40
    if description.casefold() in _GENERIC_FB_TITLES:
        description = ""
    description = _expand_truncated_description(raw_html, description)

    images = list(dict.fromkeys(meta_map.get("og:image") or []))
    return FacebookPostMeta(
        title=raw_title,
        description=description,
        image_urls=images[:6],
        is_login_wall=is_login_wall,
    )


async def fetch_facebook_og_metadata(url: str, settings: Settings) -> FacebookPostMeta:
    proxy_url = settings.media_proxy_url.strip()
    current = url
    async with httpx.AsyncClient(
        timeout=FB_TIMEOUT_SECONDS,
        follow_redirects=False,
        headers=FB_BROWSER_HEADERS,
        proxy=proxy_url or None,
    ) as client:
        for _ in range(MAX_FB_REDIRECTS + 1):
            await assert_public_url_async(current)
            async with client.stream("GET", current) as response:
                if 300 <= response.status_code < 400:
                    location = response.headers.get("location")
                    if not location:
                        break
                    current = urljoin(current, location)
                    continue
                if response.status_code in {401, 403}:
                    return FacebookPostMeta(is_login_wall=True)
                response.raise_for_status()
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_FB_HTML_BYTES:
                        break
                html_text = body.decode("utf-8", errors="replace")
                parsed = parse_facebook_html_meta(html_text)
                safe_images: list[str] = []
                for img_url in parsed.image_urls:
                    try:
                        await assert_public_url_async(img_url)
                        safe_images.append(img_url)
                    except Exception:  # noqa: S112 -- drop private/invalid image URLs
                        continue
                parsed.image_urls = safe_images
                return parsed
    return FacebookPostMeta()


async def extract_facebook_post(
    url: str,
    job_id: str,
    settings: Settings,
    analysis_pass: AnalysisPass | None = None,
    existing_signals: SignalChannels | None = None,
) -> ExtractionResult:
    try:
        meta = await fetch_facebook_og_metadata(url, settings)
    except Exception as exc:
        return ExtractionResult(
            text="",
            method="metadata_only",
            error=f"Facebook: {exc}",
        )

    thumbnail_url = meta.image_urls[0] if meta.image_urls else None
    wants_vision = analysis_pass in {"vision", "hybrid"}

    if wants_vision and (
        (existing_signals and existing_signals.visionSlides) or meta.image_urls
    ):
        vision_text = (existing_signals.visionSlides or "").strip() if existing_signals else ""
        if not vision_text and meta.image_urls:
            tmp_dir = tempfile.mkdtemp(prefix=f"news-fb-{job_id}-")
            try:
                vision_text = (
                    await asyncio.wait_for(
                        media.extract_photo_post_with_vision(meta.image_urls, tmp_dir, settings),
                        timeout=MEDIA_VISION_TIMEOUT_SECONDS,
                    )
                ).strip()
            except Exception:
                vision_text = ""
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

        if vision_text:
            combined = compose_multimodal_text(
                caption=meta.description or None,
                vision_slides=vision_text,
            )
            return ExtractionResult(
                text=combined,
                method="vision",
                title=meta.title,
                thumbnail_url=thumbnail_url,
                signals=SignalChannels(
                    caption=meta.description or None,
                    visionSlides=vision_text,
                ),
            )

    if len(meta.description) >= 40 and not meta.is_login_wall:
        return ExtractionResult(
            text=meta.description,
            method="article",
            title=meta.title,
            thumbnail_url=thumbnail_url,
            signals=SignalChannels(articleOrCaptions=meta.description),
        )

    if meta.is_login_wall:
        return ExtractionResult(
            text="",
            method="metadata_only",
            title=meta.title,
            thumbnail_url=thumbnail_url,
            error="[LOGIN_WALL] Bài viết Facebook yêu cầu đăng nhập để đọc toàn văn.",
            retryable=False,
        )

    return ExtractionResult(
        text="",
        method="metadata_only",
        title=meta.title,
        thumbnail_url=thumbnail_url,
        error="Không trích xuất được nội dung bài viết công khai từ Facebook.",
    )
