from __future__ import annotations

import re
import unicodedata
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator, model_validator

# Limits mirror the Zod schemas in lib/news/schemas.ts; a payload that exceeds them is rejected
# with HTTP 400 and the job burns its retries, so values are trimmed here instead.
MAX_TITLE_CHARS = 240
MAX_AUTHOR_CHARS = 120
MAX_ERROR_CHARS = 500
MIN_TAKEAWAY_CHARS = 5
MAX_TAKEAWAY_CHARS = 320
MAX_TAKEAWAYS = 20
MAX_TAGS = 5
MAX_WHY_IT_MATTERS_CHARS = 360
MAX_CAVEAT_CHARS = 280
MAX_CAVEATS = 5
MAX_CODE_SNIPPETS = 4
MAX_CODE_CHARS = 600

SummarizePreset = Literal["balanced", "deep_technical", "actionable"]
SignalLevel = Literal["high", "medium", "low"]

# Exactly one content-type tag leads the tag list so the Owner can filter tips from news.
# Keep in sync with NEWS_CONTENT_TYPE_TAGS in lib/news/content-type.ts.
ContentType = Literal["tip", "tutorial", "tin-moi", "quan-diem", "tuyen-dung"]
CONTENT_TYPE_TAGS: tuple[str, ...] = ("tip", "tutorial", "tin-moi", "quan-diem", "tuyen-dung")
GENERIC_NOISE_TAGS = frozenset(
    {
        "news",
        "blog",
        "article",
        "video",
        "youtube",
        "tiktok",
        "facebook",
        "tech",
        "technology",
        "update",
        "updates",
        "trending",
        "viral",
        "hot",
        "misc",
        "general",
        "other",
    }
)
_TAKEAWAY_TOKEN_RE = re.compile(r"[a-z0-9.+#-]{2,}")


def _takeaway_tokens(text: str) -> set[str]:
    lowered = text.replace("**", "").casefold().replace("đ", "d")
    folded = "".join(
        c for c in unicodedata.normalize("NFD", lowered) if unicodedata.category(c) != "Mn"
    )
    return set(_TAKEAWAY_TOKEN_RE.findall(folded))


def _repair_emphasis_markers(text: str) -> str:
    if text.count("**") % 2 == 1:
        return text.replace("**", "").strip()
    return text


def _trim_sentence_boundary(text: str, limit: int) -> str:
    cleaned = " ".join(text.strip().split())
    if len(cleaned) <= limit:
        return _repair_emphasis_markers(cleaned)
    window = cleaned[:limit]
    min_cut = limit // 2
    best_cut = -1
    for sep in (". ", "; ", "! ", "? "):
        idx = window.rfind(sep)
        if idx >= min_cut:
            best_cut = max(best_cut, idx + 1)
    if best_cut != -1:
        return _repair_emphasis_markers(window[:best_cut].strip())
    space_idx = window.rfind(" ")
    if space_idx >= min_cut:
        return _repair_emphasis_markers(window[:space_idx].strip())
    return _repair_emphasis_markers(window.strip())


def _is_near_duplicate_takeaway(candidate: str, existing: str) -> bool:
    c_norm = candidate.replace("**", "").strip().casefold()
    e_norm = existing.replace("**", "").strip().casefold()
    if c_norm == e_norm:
        return True
    c_tokens = _takeaway_tokens(candidate)
    e_tokens = _takeaway_tokens(existing)
    if len(c_tokens) < 3 or len(e_tokens) < 3:
        return False
    intersection = len(c_tokens & e_tokens)
    union = len(c_tokens | e_tokens)
    if union == 0:
        return False
    jaccard = intersection / union
    if jaccard >= 0.85:
        return True
    shorter = min(len(c_tokens), len(e_tokens))
    return shorter >= 4 and (intersection / shorter) >= 0.85


def _clip(value: object, limit: int) -> object:
    if isinstance(value, str):
        return value.strip()[:limit]
    return value


def _clip_optional(value: object, limit: int) -> object:
    if isinstance(value, str):
        cleaned = value.strip()[:limit]
        return cleaned or None
    return value


def _http_url_or_none(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip()
        if urlparse(cleaned).scheme in {"http", "https"} and urlparse(cleaned).netloc:
            return cleaned
        return None
    return value


ExtractionMethod = Literal[
    "description",
    "article",
    "captions",
    "whisper",
    "vision",
    "hybrid",
    "metadata_only",
]

AnalysisPass = Literal["default", "whisper", "vision", "hybrid", "preset"]


class SignalChannels(BaseModel):
    caption: str | None = None
    articleOrCaptions: str | None = None
    whisperTranscript: str | None = None
    visionSlides: str | None = None

    @field_validator("caption", "articleOrCaptions", "whisperTranscript", "visionSlides", mode="before")
    @classmethod
    def clip_channel(cls, value: object) -> object:
        return _clip_optional(value, 60_000)


class ClaimedJob(BaseModel):
    jobId: str
    newsItemId: str
    # "extract": snapshot only for Agent-Authored captures, never summarized here (ADR-0035)
    kind: Literal["process", "summarize", "extract"] = "process"
    preset: SummarizePreset | None = None
    analysisPass: AnalysisPass | None = None
    extractionMethod: ExtractionMethod | None = None
    sourceUrl: str
    canonicalUrl: str
    domain: str
    platform: Literal["youtube", "tiktok", "facebook", "article", "rss"]
    origin: Literal["cron", "share", "manual"]
    forceDeep: bool = False
    skipHeavyMedia: bool = False
    feedFallbackText: str | None = None
    rawText: str | None = None
    existingSignals: SignalChannels | None = None
    attempts: int = 1


class CodeSnippetItem(BaseModel):
    label: str | None = None
    language: str | None = None
    code: str = Field(min_length=1, max_length=MAX_CODE_CHARS)

    @field_validator("label", mode="before")
    @classmethod
    def clip_label(cls, value: object) -> object:
        return _clip_optional(value, 120)

    @field_validator("language", mode="before")
    @classmethod
    def clip_language(cls, value: object) -> object:
        return _clip_optional(value, 24)

    @field_validator("code", mode="before")
    @classmethod
    def clip_code(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()[:MAX_CODE_CHARS]
        return value


class NewsSummaryOutput(BaseModel):
    title: str = Field(min_length=3, max_length=180)
    tldr: str = Field(min_length=10, max_length=400)
    takeaways: list[str] = Field(min_length=1, max_length=MAX_TAKEAWAYS)
    tags: list[str] = Field(min_length=1, max_length=MAX_TAGS)
    language: Literal["vi", "en", "other"]
    whyItMatters: str | None = None
    caveats: list[str] = Field(default_factory=list, max_length=MAX_CAVEATS)
    codeOrCommands: list[CodeSnippetItem] = Field(default_factory=list, max_length=MAX_CODE_SNIPPETS)
    signalLevel: SignalLevel | None = None
    # Merged into `tags` below and left out of the payload sent to Next.js
    contentType: ContentType | None = Field(default=None, exclude=True)

    @field_validator("title", mode="before")
    @classmethod
    def trim_title(cls, value: object) -> object:
        if isinstance(value, str):
            # Keyword markers (**...**) belong to takeaways only; title renders as plain text
            return value.replace("**", "").strip()[:180]
        return value

    @field_validator("tldr", mode="before")
    @classmethod
    def trim_tldr(cls, value: object) -> object:
        if isinstance(value, str):
            return _trim_sentence_boundary(value.replace("**", ""), 400)
        return value

    @field_validator("whyItMatters", mode="before")
    @classmethod
    def trim_why_it_matters(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        trimmed = _trim_sentence_boundary(value.replace("**", ""), MAX_WHY_IT_MATTERS_CHARS)
        return trimmed if len(trimmed) >= MIN_TAKEAWAY_CHARS else None

    @field_validator("caveats", mode="before")
    @classmethod
    def normalize_caveats(cls, value: object) -> object:
        if not isinstance(value, list):
            return value or []
        cleaned: list[str] = []
        for item in value:
            text = _trim_sentence_boundary(str(item).replace("**", ""), MAX_CAVEAT_CHARS)
            if len(text) < MIN_TAKEAWAY_CHARS:
                continue
            if any(_is_near_duplicate_takeaway(text, prev) for prev in cleaned):
                continue
            cleaned.append(text)
        return cleaned[:MAX_CAVEATS]

    @field_validator("codeOrCommands", mode="before")
    @classmethod
    def normalize_code_snippets(cls, value: object) -> object:
        if not isinstance(value, list):
            return value or []
        kept: list[object] = []
        for entry in value:
            if isinstance(entry, dict) and not str(entry.get("code") or "").strip():
                continue
            kept.append(entry)
            if len(kept) >= MAX_CODE_SNIPPETS:
                break
        return kept

    @field_validator("takeaways", mode="before")
    @classmethod
    def normalize_takeaways(cls, value: object) -> object:
        if isinstance(value, list):
            cleaned: list[str] = []
            for item in value:
                text = _trim_sentence_boundary(str(item), MAX_TAKEAWAY_CHARS)
                if len(text) < MIN_TAKEAWAY_CHARS:
                    continue
                dup_idx = next(
                    (idx for idx, prev in enumerate(cleaned) if _is_near_duplicate_takeaway(text, prev)),
                    None,
                )
                if dup_idx is not None:
                    if len(text) > len(cleaned[dup_idx]):
                        cleaned[dup_idx] = text
                    continue
                cleaned.append(text)
            return cleaned[:MAX_TAKEAWAYS]
        return value

    @field_validator("tags", mode="before")
    @classmethod
    def normalize_tags(cls, value: object) -> object:
        if isinstance(value, list):
            seen: set[str] = set()
            result: list[str] = []
            for raw in value:
                cleaned = str(raw).strip().lower()[:32]
                if cleaned and cleaned not in seen:
                    seen.add(cleaned)
                    result.append(cleaned)
                if len(result) >= MAX_TAGS:
                    break
            return result
        return value

    @model_validator(mode="after")
    def lead_with_one_content_type(self) -> "NewsSummaryOutput":
        type_tags = [tag for tag in self.tags if tag in CONTENT_TYPE_TAGS]
        content_type = self.contentType or (type_tags[0] if type_tags else None)
        topic_tags = [tag for tag in self.tags if tag not in CONTENT_TYPE_TAGS]
        specific_topic_tags = [tag for tag in topic_tags if tag not in GENERIC_NOISE_TAGS]
        filtered_topic_tags = specific_topic_tags or topic_tags
        if content_type is None:
            self.tags = filtered_topic_tags[:MAX_TAGS] or self.tags
            return self
        self.tags = [content_type, *filtered_topic_tags][:MAX_TAGS]
        return self


class WorkerLlmUsage(BaseModel):
    provider: str = Field(min_length=1, max_length=32)
    model: str = Field(min_length=1, max_length=80)
    inputTokens: int = Field(default=0, ge=0)
    outputTokens: int = Field(default=0, ge=0)
    chunkCalls: int = Field(default=1, ge=1)
    latencyMs: int = Field(default=0, ge=0)


class JobCompleteReadyPayload(BaseModel):
    outcome: Literal["ready"] = "ready"
    attempt: int | None = None
    summary: NewsSummaryOutput
    extractionMethod: ExtractionMethod
    author: str | None = None
    thumbnailUrl: str | None = None
    publishedAt: str | None = None
    rawText: str | None = None
    signals: SignalChannels | None = None
    llmUsage: WorkerLlmUsage | None = None

    @field_validator("rawText", mode="before")
    @classmethod
    def clip_raw_text(cls, value: object) -> object:
        return _clip_optional(value, 120_000)

    @field_validator("author", mode="before")
    @classmethod
    def clip_author(cls, value: object) -> object:
        return _clip_optional(value, MAX_AUTHOR_CHARS)

    @field_validator("thumbnailUrl", mode="before")
    @classmethod
    def clean_thumbnail(cls, value: object) -> object:
        return _http_url_or_none(value)


class JobCompletePartialPayload(BaseModel):
    outcome: Literal["partial"] = "partial"
    attempt: int | None = None
    extractionError: str = Field(min_length=1, max_length=MAX_ERROR_CHARS)
    title: str | None = None
    author: str | None = None
    thumbnailUrl: str | None = None
    publishedAt: str | None = None
    extractionMethod: ExtractionMethod = "metadata_only"
    rawText: str | None = None
    signals: SignalChannels | None = None

    @field_validator("rawText", mode="before")
    @classmethod
    def clip_partial_raw_text(cls, value: object) -> object:
        return _clip_optional(value, 120_000)

    @field_validator("extractionError", mode="before")
    @classmethod
    def clip_extraction_error(cls, value: object) -> object:
        return _clip(value, MAX_ERROR_CHARS)

    @field_validator("title", mode="before")
    @classmethod
    def clip_title(cls, value: object) -> object:
        return _clip_optional(value, MAX_TITLE_CHARS)

    @field_validator("author", mode="before")
    @classmethod
    def clip_author(cls, value: object) -> object:
        return _clip_optional(value, MAX_AUTHOR_CHARS)

    @field_validator("thumbnailUrl", mode="before")
    @classmethod
    def clean_thumbnail(cls, value: object) -> object:
        return _http_url_or_none(value)


class JobCompleteExtractedPayload(BaseModel):
    """Result of an extract job: metadata and snapshot only, the item keeps its Agent-Authored summary."""

    outcome: Literal["extracted"] = "extracted"
    attempt: int | None = None
    extractionMethod: ExtractionMethod
    title: str | None = None
    author: str | None = None
    thumbnailUrl: str | None = None
    publishedAt: str | None = None
    rawText: str | None = None
    signals: SignalChannels | None = None

    @field_validator("rawText", mode="before")
    @classmethod
    def clip_extracted_raw_text(cls, value: object) -> object:
        return _clip_optional(value, 120_000)

    @field_validator("title", mode="before")
    @classmethod
    def clip_title(cls, value: object) -> object:
        return _clip_optional(value, MAX_TITLE_CHARS)

    @field_validator("author", mode="before")
    @classmethod
    def clip_author(cls, value: object) -> object:
        return _clip_optional(value, MAX_AUTHOR_CHARS)

    @field_validator("thumbnailUrl", mode="before")
    @classmethod
    def clean_thumbnail(cls, value: object) -> object:
        return _http_url_or_none(value)


class JobCompleteFailedPayload(BaseModel):
    outcome: Literal["failed"] = "failed"
    attempt: int | None = None
    error: str = Field(min_length=1, max_length=MAX_ERROR_CHARS)
    retryable: bool = True

    @field_validator("error", mode="before")
    @classmethod
    def clip_error(cls, value: object) -> object:
        return _clip(value, MAX_ERROR_CHARS)


JobCompletePayload = (
    JobCompleteReadyPayload
    | JobCompletePartialPayload
    | JobCompleteExtractedPayload
    | JobCompleteFailedPayload
)


DiscoverySourceType = Literal[
    "tiktok_profile",
    "github_release",
    "youtube_channel",
    "web_changelog",
]


class ClaimedDiscoveryJob(BaseModel):
    jobId: str
    sourceId: str
    sourceName: str
    sourceType: DiscoverySourceType
    targetUrl: str
    maxItems: int = Field(default=5, ge=1, le=20)
    attempts: int = 1


class DiscoveredItemPayload(BaseModel):
    url: str = Field(min_length=1, max_length=2048)
    title: str | None = None
    publishedAt: str | None = None
    description: str | None = None

    @field_validator("title", mode="before")
    @classmethod
    def clip_disc_title(cls, value: object) -> object:
        return _clip_optional(value, MAX_TITLE_CHARS)

    @field_validator("description", mode="before")
    @classmethod
    def clip_disc_desc(cls, value: object) -> object:
        return _clip_optional(value, 4000)


class DiscoveryCompleteReadyPayload(BaseModel):
    outcome: Literal["ready"] = "ready"
    attempt: int | None = None
    items: list[DiscoveredItemPayload] = Field(default_factory=list, max_length=20)


class DiscoveryCompleteFailedPayload(BaseModel):
    outcome: Literal["failed"] = "failed"
    attempt: int | None = None
    error: str = Field(min_length=1, max_length=MAX_ERROR_CHARS)
    retryable: bool = True

    @field_validator("error", mode="before")
    @classmethod
    def clip_disc_error(cls, value: object) -> object:
        return _clip(value, MAX_ERROR_CHARS)


DiscoveryCompletePayload = DiscoveryCompleteReadyPayload | DiscoveryCompleteFailedPayload
