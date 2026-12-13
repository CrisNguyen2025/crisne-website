from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
import html
from html.parser import HTMLParser
import json
import logging
import re
from typing import Any
from urllib.parse import urljoin, urlparse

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
MAX_DISCOVERY_HTML_CHARS = 512_000
_TIKTOK_PINNED_BUFFER = 3
_MAX_PLAYLIST_FETCH_CAP = 15
_TIKTOK_SNOWFLAKE_MIN_EPOCH = 1_451_606_400  # 2016-01-01T00:00:00Z
_TIKTOK_SNOWFLAKE_MAX_EPOCH = 2_524_608_000  # 2050-01-01T00:00:00Z
_TIKTOK_URL_ID_RE = re.compile(r"/(?:video|photo|v)/(\d{18,20})(?:\.html)?(?:/|$)", re.IGNORECASE)
_YT_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_ATOM_ENTRY_RE = re.compile(r"<entry\b[^>]*>(.*?)</entry>", re.IGNORECASE | re.DOTALL)
_ATOM_LINK_RE = re.compile(r"<link\b[^>]*href=[\"']([^\"']+)[\"']", re.IGNORECASE)
_ATOM_TITLE_RE = re.compile(r"<title\b[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
_ATOM_UPDATED_RE = re.compile(r"<updated\b[^>]*>(.*?)</updated>", re.IGNORECASE | re.DOTALL)
_ATOM_CONTENT_RE = re.compile(r"<content\b[^>]*>(.*?)</content>", re.IGNORECASE | re.DOTALL)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_SKIP_NAV_SEGMENTS = frozenset(
    {
        "about",
        "account",
        "careers",
        "Company",
        "contact",
        "cookies",
        "docs",
        "enterprise",
        "help",
        "legal",
        "login",
        "pricing",
        "privacy",
        "search",
        "security",
        "signup",
        "status",
        "support",
        "terms",
    }
)
_STATIC_EXT_RE = re.compile(r"\.(?:css|js|json|xml|png|jpg|jpeg|gif|svg|webp|ico|pdf|zip)$", re.IGNORECASE)
_CHROME_REGION_TAGS = frozenset({"nav", "header", "footer", "aside"})
_CONTENT_REGION_TAGS = frozenset({"main", "article"})
_BLOCK_DATE_SCOPES = frozenset({"article", "li", "section"})
_URL_DATE_RE = re.compile(r"/(20\d{2})[-/](0[1-9]|1[0-2])(?:[-/](0[1-9]|[12]\d|3[01]))?(?:/|$)")
_JSONLD_SCRIPT_RE = re.compile(
    r'<script\b[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)


def _normalize_published_iso(raw_value: str | None) -> str | None:
    text = (raw_value or "").strip()
    if not text:
        return None
    if re.fullmatch(r"20\d{2}-\d{2}-\d{2}", text):
        return f"{text}T00:00:00Z"
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        pass
    try:
        parsed = parsedate_to_datetime(text)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (TypeError, ValueError):
        return None


def _extract_url_date(path: str) -> str | None:
    m = _URL_DATE_RE.search(path)
    if not m:
        return None
    year, month, day = m.group(1), m.group(2), m.group(3) or "01"
    return f"{year}-{month}-{day}T00:00:00Z"


def _record_jsonld_node_dates(node: dict[str, Any], date_val: str, out: dict[str, str]) -> None:
    for key in ("url", "@id", "mainEntityOfPage"):
        ref = node.get(key)
        if isinstance(ref, dict):
            ref = ref.get("@id") or ref.get("url")
        if isinstance(ref, str) and ref.strip():
            out[ref.strip().split("#", 1)[0].rstrip("/")] = date_val
    headline = str(node.get("headline") or node.get("name") or "").strip().lower()
    if headline:
        out.setdefault(f"title:{headline}", date_val)


def _walk_jsonld_items(node: Any, out: dict[str, str]) -> None:
    if isinstance(node, list):
        for child in node:
            _walk_jsonld_items(child, out)
        return
    if not isinstance(node, dict):
        return
    date_val = _normalize_published_iso(
        str(node.get("datePublished") or node.get("dateCreated") or "")
    )
    if date_val:
        _record_jsonld_node_dates(node, date_val, out)
    for child in node.values():
        if isinstance(child, (dict, list)):
            _walk_jsonld_items(child, out)


def _extract_jsonld_dates(html_body: str) -> dict[str, str]:
    dates: dict[str, str] = {}
    for match in _JSONLD_SCRIPT_RE.finditer(html_body):
        raw_json = html.unescape(match.group(1)).strip()
        if not raw_json:
            continue
        try:
            parsed = json.loads(raw_json)
        except ValueError:
            continue
        _walk_jsonld_items(parsed, dates)
    return dates


class _AnchorCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[tuple[str, str, bool, str | None]] = []
        self._current_href: str | None = None
        self._current_in_content = False
        self._current_datetime: str | None = None
        self._text_parts: list[str] = []
        self._chrome_depth = 0
        self._content_depth = 0
        self._block_dates: list[str | None] = []

    def _record_time_tag(self, attrs: list[tuple[str, str | None]]) -> None:
        dt_attr = next((val for key, val in attrs if key.lower() == "datetime" and val), None)
        norm_dt = _normalize_published_iso(dt_attr)
        if not norm_dt:
            return
        if self._block_dates:
            self._block_dates[-1] = norm_dt
        for idx in range(len(self.links) - 1, -1, -1):
            link_href, lbl, in_main, existing_dt = self.links[idx]
            if existing_dt is None and (in_main or self._block_dates):
                self.links[idx] = (link_href, lbl, in_main, norm_dt)
            break

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        if tag_lower in _CHROME_REGION_TAGS:
            self._chrome_depth += 1
        elif tag_lower in _CONTENT_REGION_TAGS:
            self._content_depth += 1
        if tag_lower in _BLOCK_DATE_SCOPES:
            self._block_dates.append(None)

        if tag_lower == "time":
            self._record_time_tag(attrs)
            return

        if tag_lower != "a" or self._chrome_depth > 0:
            return
        href = next((val for key, val in attrs if key.lower() == "href" and val), None)
        if href:
            self._current_href = href.strip()
            self._current_in_content = self._content_depth > 0
            self._current_datetime = next(
                (dt for dt in reversed(self._block_dates) if dt is not None),
                None,
            )
            self._text_parts = []

    def handle_data(self, data: str) -> None:
        if self._current_href is not None:
            self._text_parts.append(data)

    def handle_endtag(self, tag: str) -> None:
        tag_lower = tag.lower()
        if tag_lower == "a" and self._current_href is not None:
            label = " ".join("".join(self._text_parts).split()).strip()
            self.links.append(
                (
                    self._current_href,
                    label,
                    self._current_in_content,
                    self._current_datetime,
                )
            )
            self._current_href = None
            self._text_parts = []
        if tag_lower in _BLOCK_DATE_SCOPES and self._block_dates:
            self._block_dates.pop()
        if tag_lower in _CHROME_REGION_TAGS and self._chrome_depth > 0:
            self._chrome_depth -= 1
        elif tag_lower in _CONTENT_REGION_TAGS and self._content_depth > 0:
            self._content_depth -= 1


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


def _extract_tiktok_snowflake_published_at(raw_id_or_url: str) -> str | None:
    cleaned = raw_id_or_url.strip()
    if not cleaned:
        return None
    item_id: str | None
    if cleaned.isdigit() and 18 <= len(cleaned) <= 20:
        item_id = cleaned
    else:
        match = _TIKTOK_URL_ID_RE.search(cleaned)
        item_id = match.group(1) if match else None
    if not item_id:
        return None
    unix_ts = int(item_id) >> 32
    if not (_TIKTOK_SNOWFLAKE_MIN_EPOCH <= unix_ts <= _TIKTOK_SNOWFLAKE_MAX_EPOCH):
        return None
    return datetime.fromtimestamp(unix_ts, tz=UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _extract_tiktok_profile_sync(
    profile_url: str,
    max_items: int,
    settings: Settings,
) -> list[dict[str, Any]]:
    assert_public_url(profile_url)
    cap = max(1, min(max_items, _MAX_PLAYLIST_FETCH_CAP))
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

    # Fetch extra slots so up to 3 pinned old videos do not starve newer posts before Next.js cutoff filtering
    fetch_cap = min(max(1, max_items) + _TIKTOK_PINNED_BUFFER, _MAX_PLAYLIST_FETCH_CAP)
    entries = await asyncio.wait_for(
        asyncio.to_thread(_extract_tiktok_profile_sync, profile_url, fetch_cap, settings),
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
        raw_item_id = str(entry.get("id") or "").strip()
        published_at = _format_entry_published_at(entry) or _extract_tiktok_snowflake_published_at(
            raw_item_id or candidate_url
        )
        discovered.append(
            DiscoveredItemPayload(
                url=candidate_url,
                title=title,
                publishedAt=published_at,
                description=desc,
            )
        )
    return discovered[:fetch_cap]


def _parse_github_repo(target_url: str) -> tuple[str, str]:
    parsed = urlparse(target_url)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    if host != "github.com":
        raise ValueError("GitHub release source phải thuộc domain github.com.")
    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) < 2:
        raise ValueError("URL GitHub cần có dạng https://github.com/<owner>/<repo>.")
    repo = parts[1].removesuffix(".git")
    return parts[0], repo


def _strip_html_tags(raw: str) -> str:
    return " ".join(_HTML_TAG_RE.sub(" ", html.unescape(raw)).split()).strip()


def _parse_github_atom_entries(atom_xml: str, cap: int) -> list[DiscoveredItemPayload]:
    items: list[DiscoveredItemPayload] = []
    for block in _ATOM_ENTRY_RE.findall(atom_xml):
        link_m = _ATOM_LINK_RE.search(block)
        if not link_m:
            continue
        url = html.unescape(link_m.group(1)).strip()
        if not url.startswith(("http://", "https://")):
            continue
        title_m = _ATOM_TITLE_RE.search(block)
        updated_m = _ATOM_UPDATED_RE.search(block)
        content_m = _ATOM_CONTENT_RE.search(block)
        title = _strip_html_tags(title_m.group(1)) if title_m else None
        published_at = html.unescape(updated_m.group(1)).strip() if updated_m else None
        desc = _strip_html_tags(content_m.group(1))[:4000] if content_m else None
        items.append(
            DiscoveredItemPayload(
                url=url,
                title=title or None,
                publishedAt=published_at or None,
                description=desc or None,
            )
        )
        if len(items) >= cap:
            break
    return items


async def _fetch_github_atom_fallback(
    client: httpx.AsyncClient,
    owner: str,
    repo: str,
    cap: int,
) -> list[DiscoveredItemPayload]:
    atom_url = f"https://github.com/{owner}/{repo}/releases.atom"
    await assert_public_url_async(atom_url)
    resp = await client.get(atom_url)
    resp.raise_for_status()
    raw_items = _parse_github_atom_entries(resp.text[:MAX_DISCOVERY_HTML_CHARS], cap)
    verified: list[DiscoveredItemPayload] = []
    for item in raw_items:
        await assert_public_url_async(item.url)
        verified.append(item)
    return verified


def _release_dict_to_payload(rel: dict[str, Any]) -> DiscoveredItemPayload | None:
    if rel.get("draft") or rel.get("prerelease"):
        return None
    html_url = str(rel.get("html_url") or "").strip()
    if not html_url.startswith(("http://", "https://")):
        return None
    title = str(rel.get("name") or rel.get("tag_name") or "").strip() or None
    published_at = str(rel.get("published_at") or "").strip() or None
    body = str(rel.get("body") or "").strip()[:4000] or None
    return DiscoveredItemPayload(
        url=html_url,
        title=title,
        publishedAt=published_at,
        description=body,
    )


async def discover_github_releases(
    target_url: str,
    max_items: int,
) -> list[DiscoveredItemPayload]:
    await assert_public_url_async(target_url)
    owner, repo = _parse_github_repo(target_url)
    cap = max(1, min(max_items, 10))
    api_url = f"https://api.github.com/repos/{owner}/{repo}/releases?per_page={min(cap * 2, 20)}"
    await assert_public_url_async(api_url)

    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "crisne-news-worker/1.0",
    }
    async with httpx.AsyncClient(
        timeout=DISCOVERY_SOCKET_TIMEOUT_SECONDS,
        headers=headers,
        follow_redirects=True,
    ) as http:
        resp = await http.get(api_url)
        if resp.status_code in {403, 429}:
            return await _fetch_github_atom_fallback(http, owner, repo, cap)
        resp.raise_for_status()
        payload = resp.json()

    if not isinstance(payload, list):
        return []
    discovered: list[DiscoveredItemPayload] = []
    for raw_rel in payload:
        if not isinstance(raw_rel, dict):
            continue
        item = _release_dict_to_payload(raw_rel)
        if item is None:
            continue
        await assert_public_url_async(item.url)
        discovered.append(item)
        if len(discovered) >= cap:
            break
    return discovered


def _normalize_youtube_channel_url(target_url: str) -> str:
    parsed = urlparse(target_url)
    clean_path = parsed.path.rstrip("/")
    if clean_path.endswith(("/videos", "/shorts", "/streams")):
        return target_url
    if clean_path.startswith(("/@", "/channel/", "/c/", "/user/")):
        return parsed._replace(path=f"{clean_path}/videos").geturl()
    return target_url


def _resolve_youtube_entry_url(entry: dict[str, Any]) -> str | None:
    for key in ("webpage_url", "url", "original_url"):
        raw = str(entry.get(key) or "").strip()
        if raw.startswith(("http://", "https://")):
            return raw
    vid = str(entry.get("id") or "").strip()
    if _YT_VIDEO_ID_RE.match(vid):
        return f"https://www.youtube.com/watch?v={vid}"
    return None


async def discover_youtube_channel(
    target_url: str,
    max_items: int,
    settings: Settings,
) -> list[DiscoveredItemPayload]:
    await assert_public_url_async(target_url)
    channel_url = _normalize_youtube_channel_url(target_url)
    await assert_public_url_async(channel_url)
    entries = await asyncio.wait_for(
        asyncio.to_thread(_extract_tiktok_profile_sync, channel_url, max_items, settings),
        timeout=DISCOVERY_WALL_TIMEOUT_SECONDS,
    )
    cap = max(1, min(max_items, 10))
    discovered: list[DiscoveredItemPayload] = []
    seen_urls: set[str] = set()
    for entry in entries:
        candidate_url = _resolve_youtube_entry_url(entry)
        if not candidate_url or candidate_url in seen_urls:
            continue
        try:
            await assert_public_url_async(candidate_url)
        except Exception:  # noqa: S112 -- ignore private/invalid video URLs
            continue
        seen_urls.add(candidate_url)
        title = str(entry.get("title") or "").strip() or None
        desc = str(entry.get("description") or "").strip() or None
        discovered.append(
            DiscoveredItemPayload(
                url=candidate_url,
                title=title,
                publishedAt=_format_entry_published_at(entry),
                description=desc,
            )
        )
        if len(discovered) >= cap:
            break
    return discovered


def _is_article_like_path(path: str, base_path: str) -> bool:
    clean = path.rstrip("/")
    if not clean or clean == base_path.rstrip("/"):
        return False
    if _STATIC_EXT_RE.search(clean):
        return False
    segments = [seg for seg in clean.split("/") if seg]
    if not segments:
        return False
    if any(seg.lower() in _SKIP_NAV_SEGMENTS for seg in segments):
        return False
    slug = segments[-1]
    return len(segments) >= 2 or "-" in slug or any(ch.isdigit() for ch in slug)


async def discover_web_changelog(
    target_url: str,
    max_items: int,
) -> list[DiscoveredItemPayload]:
    await assert_public_url_async(target_url)
    cap = max(1, min(max_items, 10))
    headers = {"User-Agent": "Mozilla/5.0 (compatible; crisne-news-worker/1.0)"}
    async with httpx.AsyncClient(
        timeout=DISCOVERY_SOCKET_TIMEOUT_SECONDS,
        headers=headers,
        follow_redirects=True,
    ) as http:
        resp = await http.get(target_url)
        final_url = str(resp.url)
        await assert_public_url_async(final_url)
        resp.raise_for_status()
        html_body = resp.text[:MAX_DISCOVERY_HTML_CHARS]

    base_parsed = urlparse(final_url)
    base_host = (base_parsed.hostname or "").lower().removeprefix("www.")
    jsonld_dates = _extract_jsonld_dates(html_body)
    collector = _AnchorCollector()
    collector.feed(html_body)

    content_links = [entry for entry in collector.links if entry[2]]
    candidate_pool = content_links if content_links else collector.links

    discovered: list[DiscoveredItemPayload] = []
    seen_urls: set[str] = set()
    for raw_href, label, _in_content, nearby_dt in candidate_pool:
        if raw_href.startswith(("#", "mailto:", "javascript:", "tel:")):
            continue
        full_url = urljoin(final_url, raw_href).split("#", 1)[0]
        cand_parsed = urlparse(full_url)
        cand_host = (cand_parsed.hostname or "").lower().removeprefix("www.")
        if cand_parsed.scheme not in {"http", "https"} or cand_host != base_host:
            continue
        if not _is_article_like_path(cand_parsed.path, base_parsed.path):
            continue
        if full_url in seen_urls:
            continue
        await assert_public_url_async(full_url)
        seen_urls.add(full_url)
        published_at = (
            nearby_dt
            or jsonld_dates.get(full_url.rstrip("/"))
            or jsonld_dates.get(f"title:{label.lower()}")
            or _extract_url_date(cand_parsed.path)
        )
        discovered.append(
            DiscoveredItemPayload(
                url=full_url,
                title=label[:240] if len(label) >= 4 else None,
                publishedAt=published_at,
            )
        )
        if len(discovered) >= cap:
            break
    return discovered


async def _dispatch_discovery_job(
    job: ClaimedDiscoveryJob,
    settings: Settings,
) -> list[DiscoveredItemPayload]:
    if job.sourceType == "github_release":
        return await discover_github_releases(job.targetUrl, job.maxItems)
    if job.sourceType == "youtube_channel":
        return await discover_youtube_channel(job.targetUrl, job.maxItems, settings)
    if job.sourceType == "web_changelog":
        return await discover_web_changelog(job.targetUrl, job.maxItems)
    return await discover_tiktok_profile(job.targetUrl, job.maxItems, settings)


async def process_discovery_job(
    job: ClaimedDiscoveryJob,
    client: NextJsJobClient,
    settings: Settings,
) -> str:
    try:
        items = await _dispatch_discovery_job(job, settings)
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
                    error=formatted[:500] or f"Lỗi quét nguồn {job.sourceType}.",
                    retryable=retryable,
                ),
            )
        except Exception as report_exc:
            log.warning("Failed to report discovery job %s failure: %s", job.jobId, report_exc)
        return "failed"
