from __future__ import annotations

import re
from urllib.parse import urlparse

import httpx

from news_worker.extractors.base import ExtractionResult

_STATUS_RE = re.compile(r"^/([^/]+)/status/(\d+)")


def extract_tweet_id(url: str) -> str | None:
    parsed = urlparse(url)
    host = parsed.netloc.lower().removeprefix("www.")
    if host not in {"x.com", "twitter.com"}:
        return None
    match = _STATUS_RE.match(parsed.path)
    return match.group(2) if match else None


async def extract_x_twitter(url: str) -> ExtractionResult | None:
    tweet_id = extract_tweet_id(url)
    if not tweet_id:
        return None

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            syn_res = await client.get(
                "https://cdn.syndication.twimg.com/tweet-result",
                params={"id": tweet_id, "lang": "en"},
                headers={"User-Agent": "CrisneNewsBot/1.0 (+https://crisne.blog)"},
            )
            if syn_res.status_code == 200:
                data = syn_res.json()
                text = (data.get("text") or "").strip()
                user = data.get("user") or {}
                author_name = user.get("name") or user.get("screen_name")
                created_at = data.get("created_at")
                if text:
                    return ExtractionResult(
                        text=text,
                        method="article",
                        title=f"{author_name}: {text[:100]}" if author_name else text[:100],
                        author=author_name,
                        published_at=created_at,
                    )

            oembed_res = await client.get(
                "https://publish.twitter.com/oembed",
                params={"url": url, "omit_script": "1"},
            )
            if oembed_res.status_code == 200:
                oembed = oembed_res.json()
                html = str(oembed.get("html") or "")
                plain = re.sub(r"<[^>]+>", " ", html)
                plain = re.sub(r"\s+", " ", plain).strip()
                author_name = oembed.get("author_name")
                if plain:
                    return ExtractionResult(
                        text=plain,
                        method="article",
                        title=f"{author_name}: {plain[:100]}" if author_name else plain[:100],
                        author=author_name,
                    )
    except Exception:
        return None
    return None
