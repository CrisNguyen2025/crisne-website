from __future__ import annotations

import base64
import logging
import re
from urllib.parse import urlparse

import httpx

from news_worker.config import Settings
from news_worker.extractors.base import ExtractionResult

log = logging.getLogger(__name__)

_REPO_RE = re.compile(r"^/([^/]+)/([^/]+?)(?:\.git)?/?$")
_ISSUE_PR_RE = re.compile(r"^/([^/]+)/([^/]+)/(issues|pull)/(\d+)(?:/.*)?$")
_RELEASE_RE = re.compile(r"^/([^/]+)/([^/]+)/releases/tag/([^/]+)/?$")


def is_github_url(url: str) -> bool:
    parsed = urlparse(url)
    host = parsed.netloc.lower().removeprefix("www.")
    return host == "github.com" and (
        bool(_ISSUE_PR_RE.match(parsed.path))
        or bool(_RELEASE_RE.match(parsed.path))
        or bool(_REPO_RE.match(parsed.path))
    )


def _gh_headers(settings: Settings) -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CrisneNewsBot/1.0 (+https://crisne.blog)",
    }
    token = (getattr(settings, "github_token", "") or "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


async def _fetch_repo_summary(
    client: httpx.AsyncClient, owner: str, repo: str, headers: dict[str, str]
) -> ExtractionResult | None:
    repo_res = await client.get(f"https://api.github.com/repos/{owner}/{repo}", headers=headers)
    if repo_res.status_code != 200:
        return None
    repo_data = repo_res.json()

    parts = [
        f"GitHub Repository: {repo_data.get('full_name') or f'{owner}/{repo}'}",
    ]
    if repo_data.get("description"):
        parts.append(f"Description: {repo_data['description']}")
    meta_bits = []
    if repo_data.get("language"):
        meta_bits.append(f"Language: {repo_data['language']}")
    if isinstance(repo_data.get("stargazers_count"), int):
        meta_bits.append(f"Stars: {repo_data['stargazers_count']}")
    topics = repo_data.get("topics") or []
    if topics:
        meta_bits.append(f"Topics: {', '.join(topics[:8])}")
    if meta_bits:
        parts.append(" | ".join(meta_bits))

    readme_res = await client.get(
        f"https://api.github.com/repos/{owner}/{repo}/readme",
        headers=headers,
    )
    if readme_res.status_code == 200:
        readme_data = readme_res.json()
        encoded = readme_data.get("content")
        if isinstance(encoded, str) and encoded.strip():
            try:
                decoded = base64.b64decode(encoded).decode("utf-8", errors="replace")
                parts.append("\n## README\n" + decoded[:16_000])
            except Exception as exc:
                log.debug("Failed to decode GitHub README for %s/%s: %s", owner, repo, exc)

    owner_info = repo_data.get("owner") or {}
    return ExtractionResult(
        text="\n\n".join(parts),
        method="article",
        title=f"{owner}/{repo}" + (f": {repo_data['description']}" if repo_data.get("description") else ""),
        author=owner_info.get("login"),
        published_at=repo_data.get("pushed_at"),
    )


async def extract_github(url: str, settings: Settings) -> ExtractionResult | None:
    parsed = urlparse(url)
    host = parsed.netloc.lower().removeprefix("www.")
    if host != "github.com":
        return None

    headers = _gh_headers(settings)
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            if match := _ISSUE_PR_RE.match(parsed.path):
                owner, repo, kind, number = match.groups()
                endpoint_kind = "pulls" if kind == "pull" else "issues"
                res = await client.get(
                    f"https://api.github.com/repos/{owner}/{repo}/{endpoint_kind}/{number}",
                    headers=headers,
                )
                if res.status_code != 200:
                    return None
                data = res.json()
                title = data.get("title") or f"{owner}/{repo}#{number}"
                body = (data.get("body") or "").strip()
                user = (data.get("user") or {}).get("login")
                return ExtractionResult(
                    text=f"{title}\n\nRepo: {owner}/{repo} #{number}\nState: {data.get('state')}\n\n{body}".strip(),
                    method="article",
                    title=title,
                    author=user,
                    published_at=data.get("created_at"),
                )

            if match := _RELEASE_RE.match(parsed.path):
                owner, repo, tag = match.groups()
                res = await client.get(
                    f"https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag}",
                    headers=headers,
                )
                if res.status_code != 200:
                    return None
                data = res.json()
                title = data.get("name") or f"{owner}/{repo} {tag}"
                body = (data.get("body") or "").strip()
                author = (data.get("author") or {}).get("login")
                return ExtractionResult(
                    text=f"{title} ({tag})\n\n{body}".strip(),
                    method="article",
                    title=title,
                    author=author,
                    published_at=data.get("published_at"),
                )

            if match := _REPO_RE.match(parsed.path):
                owner, repo = match.groups()
                return await _fetch_repo_summary(client, owner, repo, headers)
    except Exception:
        return None
    return None
