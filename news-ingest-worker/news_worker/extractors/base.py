from __future__ import annotations

import re
from dataclasses import dataclass

from news_worker.schemas import ExtractionMethod, SignalChannels


URL_PATTERN = re.compile(r"https?://\S+")
HASHTAG_PATTERN = re.compile(r"(?:^|\s)[#@][\w.\-]+")
WHITESPACE_PATTERN = re.compile(r"\s+")


@dataclass
class ExtractionResult:
    text: str
    method: ExtractionMethod
    title: str | None = None
    author: str | None = None
    thumbnail_url: str | None = None
    published_at: str | None = None
    error: str | None = None
    signals: SignalChannels | None = None
    retryable: bool = True


def compose_multimodal_text(
    *,
    caption: str | None = None,
    article_or_captions: str | None = None,
    whisper_transcript: str | None = None,
    vision_slides: str | None = None,
) -> str:
    sections: list[str] = []
    if caption and caption.strip():
        sections.append(f"[CAPTION]:\n{caption.strip()}")
    if article_or_captions and article_or_captions.strip():
        sections.append(f"[CONTENT / SUBTITLES]:\n{article_or_captions.strip()}")
    if whisper_transcript and whisper_transcript.strip():
        sections.append(f"[AUDIO TRANSCRIPT]:\n{whisper_transcript.strip()}")
    if vision_slides and vision_slides.strip():
        sections.append(f"[VISUAL SLIDES / SCREEN]:\n{vision_slides.strip()}")
    return "\n\n".join(sections).strip()


def clean_meaningful_text(raw: str | None) -> str:
    """Removes bare URLs, hashtags/mentions, and extra whitespace to measure real signal."""
    if not raw:
        return ""
    without_urls = URL_PATTERN.sub(" ", raw)
    without_tags = HASHTAG_PATTERN.sub(" ", without_urls)
    return WHITESPACE_PATTERN.sub(" ", without_tags).strip()


def has_meaningful_text(raw: str | None, min_chars: int = 300) -> bool:
    return len(clean_meaningful_text(raw)) >= min_chars


def count_meaningful_words(raw: str | None) -> int:
    cleaned = clean_meaningful_text(raw)
    if not cleaned:
        return 0
    return len([w for w in cleaned.split(" ") if len(w) >= 2])
