"""Owner-only Techstack Radar (/radar, ADR-0026).

Cross-references dependency manifests from the Owner's GitHub Connector (plus active
`OwnerMemory` `kind="techstack"` facts) against the Roadmap catalog to surface:
- Mastered technologies (`known`)
- Technologies currently in progress (`learning` / `target`)
- Blind-spot gaps used in real projects but missing from the Roadmap (suggested via `/draft` / `Preview -> ok`, never auto-created).
"""

from __future__ import annotations

from dataclasses import dataclass, field
import logging
import re
from typing import Any, Optional, Sequence

import httpx

from rag_service.config import settings
from rag_service.core.memory import owner_memory_store
from rag_service.domains.roadmap.lesson_status import _status_of
from rag_service.domains.roadmap.retrieval.relevance import fold

log = logging.getLogger(__name__)

GITHUB_SCAN_TIMEOUT = 15.0
_TOKEN_RE = re.compile(r"[a-z0-9.+#-]{2,}")


@dataclass(frozen=True)
class GithubRadarFetchResult:
    ok: bool
    account_login: str = ""
    repos: tuple[str, ...] = ()
    detected_tech: tuple[str, ...] = ()
    tech_versions: dict[str, int] = field(default_factory=dict)
    error_code: Optional[str] = None


@dataclass(frozen=True)
class VersionDriftItem:
    tech: str
    repo_major: int
    lesson_major: int
    lesson_title: str


@dataclass(frozen=True)
class RadarAnalysis:
    known_tech: tuple[str, ...]
    in_progress_tech: tuple[str, ...]
    missing_gaps: tuple[str, ...]
    source_summary: str
    version_drift: tuple[VersionDriftItem, ...] = ()


def _norm_tokens(text: str) -> set[str]:
    return set(_TOKEN_RE.findall(fold(text.lower())))


def _matches_lesson_corpus(tech: str, lesson_blob_list: list[tuple[set[str], str, str]]) -> Optional[str]:
    tech_fold = fold(tech.lower()).strip()
    tech_parts = [t for t in _norm_tokens(tech) if t not in {"js", "css", "api", "sdk", "cli"}]
    if not tech_parts and tech_fold:
        tech_parts = [tech_fold]

    best_status: Optional[str] = None
    rank = {"known": 3, "learning": 2, "target": 1}
    for tokens, full_fold, status in lesson_blob_list:
        matched = (tech_fold and len(tech_fold) >= 3 and tech_fold in full_fold) or any(
            part in tokens for part in tech_parts if len(part) >= 3
        )
        if not matched:
            continue
        if best_status is None or rank.get(status, 0) > rank.get(best_status, 0):
            best_status = status
    return best_status


async def fetch_github_radar_scan() -> GithubRadarFetchResult:
    """Call Next.js `/api/v1/connectors/github/scan` using `ADMIN_API_KEY`."""
    base_url = settings.nextjs_api_base_url.rstrip("/")
    admin_key = (settings.admin_api_key or "").strip()
    if not base_url or not admin_key:
        return GithubRadarFetchResult(ok=False, error_code="GITHUB_CONFIG_MISSING")

    headers = {"Content-Type": "application/json", "x-admin-key": admin_key}
    try:
        async with httpx.AsyncClient(base_url=base_url, headers=headers, timeout=GITHUB_SCAN_TIMEOUT) as client:
            resp = await client.post("/api/v1/connectors/github/scan", json={})
    except httpx.HTTPError as exc:
        log.debug("techstack_radar: GitHub scan HTTP error: %s", exc)
        return GithubRadarFetchResult(ok=False, error_code="GITHUB_HTTP_ERROR")

    body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
    if resp.status_code == 200 and isinstance(body, dict):
        repos = tuple(
            str(r.get("repo"))
            for r in (body.get("reposScanned") or [])
            if isinstance(r, dict) and r.get("repo")
        )
        detected = tuple(str(t) for t in (body.get("detectedTech") or []) if str(t).strip())
        raw_versions = body.get("techVersions") or {}
        tech_versions = {
            str(k): int(v)
            for k, v in (raw_versions.items() if isinstance(raw_versions, dict) else ())
            if isinstance(k, str) and isinstance(v, (int, float))
        }
        return GithubRadarFetchResult(
            ok=True,
            account_login=str(body.get("accountLogin") or ""),
            repos=repos,
            detected_tech=detected,
            tech_versions=tech_versions,
        )

    code = str(body.get("code") or "") if isinstance(body, dict) else ""
    return GithubRadarFetchResult(ok=False, error_code=code or f"HTTP_{resp.status_code}")


async def collect_memory_techstack() -> list[str]:
    """Extract active `kind='techstack'` entries from OwnerMemory as fallback/supplement."""
    try:
        memories = await owner_memory_store.list_active()
    except Exception:
        return []
    extracted: list[str] = []
    seen: set[str] = set()
    for mem in memories:
        if getattr(mem, "kind", "") != "techstack":
            continue
        raw = str(getattr(mem, "content", "") or "")
        for part in re.split(r"[,;/·•\n]+", raw):
            cleaned = part.strip(" -–:.")
            key = fold(cleaned.lower())
            if 2 <= len(cleaned) <= 40 and key not in seen:
                seen.add(key)
                extracted.append(cleaned)
    return extracted[:25]


def _extract_lesson_tech_versions(tech: str, lesson_text_fold: str) -> list[int]:
    tech_parts = [t for t in _norm_tokens(tech) if t not in {"js", "css", "api", "sdk", "cli"}]
    if not tech_parts:
        tech_parts = [fold(tech.lower()).strip()]
    aliases: list[str] = []
    for part in tech_parts:
        if len(part) >= 2:
            aliases.append(re.escape(part))
            if part.endswith(".js"):
                aliases.append(re.escape(part[:-3]) + r"(?:\.?js)?")
    if not aliases:
        return []
    alias_group = "|".join(dict.fromkeys(aliases))
    pattern = re.compile(rf"\b(?:{alias_group})\s*(?:v|version)?\s*(\d{{1,2}})\b", re.IGNORECASE)
    return [int(m.group(1)) for m in pattern.finditer(lesson_text_fold)]


def _detect_version_drift(
    tech: str,
    repo_major: int | None,
    roadmap_items: Sequence[dict[str, Any]],
) -> Optional[VersionDriftItem]:
    if repo_major is None or repo_major <= 0:
        return None
    tech_parts = [t for t in _norm_tokens(tech) if t not in {"js", "css", "api", "sdk", "cli"}]
    tech_fold = fold(tech.lower()).strip()

    found: list[tuple[int, str]] = []
    for item in roadmap_items:
        title = str(item.get("title") or "")
        blob = fold(f"{title} {item.get('section') or ''} {item.get('topic_title') or ''}".lower())
        tokens = _norm_tokens(blob)
        if not ((tech_fold and tech_fold in blob) or any(p in tokens for p in tech_parts if len(p) >= 3)):
            continue
        for ver in _extract_lesson_tech_versions(tech, blob):
            found.append((ver, title))

    if not found:
        return None
    highest_lesson_ver, sample_title = max(found, key=lambda pair: pair[0])
    if highest_lesson_ver >= repo_major:
        return None
    return VersionDriftItem(
        tech=tech,
        repo_major=repo_major,
        lesson_major=highest_lesson_ver,
        lesson_title=sample_title,
    )


def analyze_techstack_radar(
    detected_tech: Sequence[str],
    roadmap_items: Sequence[dict[str, Any]],
    source_summary: str,
    tech_versions: Optional[dict[str, int]] = None,
) -> RadarAnalysis:
    lesson_blobs: list[tuple[set[str], str, str]] = []
    for item in roadmap_items:
        text = f"{item.get('title') or ''} {item.get('section') or ''} {item.get('topic_title') or ''}"
        lesson_blobs.append((_norm_tokens(text), fold(text.lower()), _status_of(item)))

    known: list[str] = []
    in_progress: list[str] = []
    missing: list[str] = []
    drift: list[VersionDriftItem] = []
    versions_map = tech_versions or {}
    seen: set[str] = set()

    for raw_tech in detected_tech:
        tech = raw_tech.strip()
        key = fold(tech.lower())
        if not tech or key in seen:
            continue
        seen.add(key)
        status = _matches_lesson_corpus(tech, lesson_blobs)
        if status == "known":
            known.append(tech)
        elif status in {"learning", "target"}:
            in_progress.append(tech)
        else:
            missing.append(tech)
        if status in {"known", "learning", "target"}:
            drift_item = _detect_version_drift(tech, versions_map.get(tech), roadmap_items)
            if drift_item is not None:
                drift.append(drift_item)

    return RadarAnalysis(
        known_tech=tuple(known),
        in_progress_tech=tuple(in_progress),
        missing_gaps=tuple(missing),
        source_summary=source_summary,
        version_drift=tuple(drift),
    )


def format_techstack_radar_reply(analysis: RadarAnalysis) -> tuple[str, list[dict[str, str]]]:
    if not (analysis.known_tech or analysis.in_progress_tech or analysis.missing_gaps):
        return (
            "📡 **Techstack Radar (`/radar`)**\n\n"
            "Hiện chưa có dữ liệu tech stack từ **GitHub Connector** hoặc **Owner Memory (`techstack`)**.\n\n"
            "- Kết nối GitHub repo qua `/api/v1/connectors/github/config` (chỉ đọc `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`), hoặc\n"
            "- Lưu nhanh bằng `/remember Techstack dự án hiện tại: Next.js, FastAPI, LangGraph, Turso`.",
            [],
        )

    lines = [
        f"📡 **Techstack Radar (`/radar`)** — *{analysis.source_summary}*\n",
        f"- ✅ Đã có bài `known`: **{len(analysis.known_tech)}**",
        f"- 📖 Đang trong lộ trình (`learning`/`target`): **{len(analysis.in_progress_tech)}**",
        f"- 🕳️ Điểm mù chưa có bài học: **{len(analysis.missing_gaps)}**",
    ]
    if analysis.known_tech:
        lines.append("\n**Đã nắm vững:** " + ", ".join(f"`{t}`" for t in analysis.known_tech[:10]))
    if analysis.in_progress_tech:
        lines.append("\n**Đang học / Mục tiêu:** " + ", ".join(f"`{t}`" for t in analysis.in_progress_tech[:10]))
    if analysis.version_drift:
        lines.append("\n**🔄 Lệch phiên bản major (cần rà soát Lesson):**")
        for item in analysis.version_drift[:6]:
            lines.append(
                f"- `{item.tech}` **v{item.repo_major}** trong repo (Lesson đang ghi **v{item.lesson_major}**: *{item.lesson_title}*)"
            )

    suggestions: list[dict[str, str]] = []
    if analysis.missing_gaps:
        lines.append("\n**⚠️ Công nghệ đang dùng nhưng chưa có Lesson trong lộ trình:**")
        for idx, gap in enumerate(analysis.missing_gaps[:6], start=1):
            lines.append(f"{idx}. **{gap}**")
            if len(suggestions) < 3:
                suggestions.append({
                    "label": f"Soạn bài {gap}",
                    "prompt": f"/draft Bài học {gap}",
                })
        lines.append("\n💡 Chọn một gợi ý bên dưới hoặc gõ `/draft Bài học <tên công nghệ>` để tạo Preview.")
    else:
        lines.append("\n✨ Toàn bộ công nghệ phát hiện đều đã có mặt trong lộ trình học của bạn!")

    return "\n".join(lines), suggestions
