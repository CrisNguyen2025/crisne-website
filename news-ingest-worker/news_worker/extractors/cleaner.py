from __future__ import annotations

import re
import unicodedata

from news_worker.extractors.base import clean_meaningful_text

_CAPTION_TAG_RE = re.compile(
    r"(?:\[(?:music|applause|laughter|inaudible|cheering|âm\s*nhạc|vỗ\s*tay|tiếng\s*cười|nhạc)\]"
    r"|♪[^♪\n]{0,80}♪|♪+)",
    re.IGNORECASE,
)
_EMAIL_RE = re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b")
_TIMESTAMP_LINE_RE = re.compile(r"^\s*(?:\[\s*)?(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\s*\])?(?:\s*[-–—:]\s*|\s+).+")
_MULTI_SPACE_RE = re.compile(r"[ \t]{2,}")
_MULTI_BLANK_RE = re.compile(r"\n{3,}")
_NON_WORD_RE = re.compile(r"[^\w\s]", re.UNICODE)

_CTA_AND_PROMO_PHRASES = (
    "subscribe to our newsletter",
    "subscribe to my newsletter",
    "sign up for free",
    "like and subscribe",
    "smash that like button",
    "hit the bell",
    "follow me on",
    "comment below",
    "link in bio",
    "link in the description",
    "link ở bio",
    "follow để xem phần",
    "lưu lại ngay",
    "bấm vào giỏ hàng",
    "join our discord",
    "buy me a coffee",
    "support me on patreon",
    "patreon.com/",
    "share this post",
    "sponsored by",
    "brought to you by",
    "today's sponsor",
    "this video is sponsored",
    "affiliate link",
    "paid partnership",
    "advertisement",
    "we're hiring",
    "we are hiring",
    "job board",
    "tài trợ bởi",
    "mã giảm giá",
    "quảng cáo",
    "accept all cookies",
    "privacy policy",
    "terms of service",
    "all rights reserved",
)

_PROMO_CODE_RE = re.compile(
    r"\b(?:use\s+code|promo\s+code|coupon\s+code|nhập\s+mã)\s+[A-Z0-9_-]{2,24}\b.*\b\d{1,2}%\s*(?:off|giảm)?\b",
    re.IGNORECASE,
)

_FOOTER_HEADINGS = frozenset(
    {
        "related posts",
        "read more",
        "further reading",
        "more from",
        "about the author",
        "recommended for you",
        "you might also like",
        "leave a reply",
        "bài viết liên quan",
        "xem thêm",
        "về tác giả",
    }
)

_SHORT_META_LINE_RE = re.compile(
    r"^\s*(?:https?://\S+|(?:[#@][\w.\-]+(?:\s+|$))+|\d+\s*(?:likes?|comments?|shares?|views?|followers?))\s*$",
    re.IGNORECASE,
)


def _fold_line(text: str) -> str:
    lowered = text.casefold().replace("đ", "d")
    return "".join(
        c for c in unicodedata.normalize("NFD", lowered) if unicodedata.category(c) != "Mn"
    )


def strip_transcript_noise(text: str) -> str:
    if not text:
        return ""
    cleaned = _CAPTION_TAG_RE.sub(" ", text)
    lines = [_MULTI_SPACE_RE.sub(" ", line).strip() for line in cleaned.splitlines()]
    return _MULTI_BLANK_RE.sub("\n\n", "\n".join(lines)).strip()


def is_noise_or_promo_line(line: str, platform: str = "article") -> bool:
    stripped = line.strip()
    if not stripped:
        return False
    lowered = stripped.casefold()
    if len(stripped) <= 280 and any(phrase in lowered for phrase in _CTA_AND_PROMO_PHRASES):
        return True
    if _PROMO_CODE_RE.search(stripped):
        return True
    return bool(platform in {"youtube", "tiktok"} and _SHORT_META_LINE_RE.match(stripped))


def is_footer_boundary(line: str) -> bool:
    stripped = line.strip().strip("#:*_- ").casefold()
    if not stripped or len(stripped) > 48:
        return False
    if stripped in _FOOTER_HEADINGS:
        return True
    return any(stripped.startswith(f"{heading}:") or stripped.startswith(f"{heading} ") for heading in ("more from", "about the author"))


def dedupe_consecutive_lines(lines: list[str]) -> list[str]:
    result: list[str] = []
    prev_norm = ""
    for line in lines:
        stripped = line.strip()
        if not stripped:
            if result and result[-1] != "":
                result.append("")
            continue
        norm = _NON_WORD_RE.sub("", _fold_line(stripped)).strip()
        if norm and norm == prev_norm:
            continue
        result.append(stripped)
        if norm:
            prev_norm = norm
    return result


def is_substantive_description(raw: str | None, min_chars: int = 300) -> bool:
    if not raw or not raw.strip():
        return False
    lines = [line.strip() for line in raw.splitlines() if line.strip()]
    kept_lines: list[str] = []
    noise_lines = 0

    for line in lines:
        if _TIMESTAMP_LINE_RE.match(line) or _SHORT_META_LINE_RE.match(line) or is_noise_or_promo_line(line, "youtube"):
            noise_lines += 1
            continue
        no_emails = _EMAIL_RE.sub(" ", line)
        meaningful = clean_meaningful_text(no_emails)
        if not meaningful:
            noise_lines += 1
            continue
        kept_lines.append(meaningful)

    if len(lines) >= 4 and (noise_lines / len(lines)) >= 0.65:
        return False

    combined = " ".join(kept_lines).strip()
    return len(combined) >= min_chars


def clean_extracted_text(
    raw: str,
    *,
    platform: str = "article",
    method: str | None = None,
) -> str:
    if not raw or not raw.strip():
        return ""

    transcript_cleaned = (
        strip_transcript_noise(raw)
        if method in {"captions", "whisper"} or platform in {"youtube", "tiktok"}
        else raw.strip()
    )

    raw_lines = transcript_cleaned.splitlines()
    total_non_empty = sum(1 for ln in raw_lines if ln.strip())
    kept: list[str] = []
    seen_non_empty = 0

    for line in raw_lines:
        stripped = line.strip()
        if stripped:
            seen_non_empty += 1
            if total_non_empty >= 6 and (seen_non_empty / total_non_empty) > 0.55 and is_footer_boundary(stripped):
                break
            if is_noise_or_promo_line(stripped, platform):
                continue
        kept.append(line)

    deduped = dedupe_consecutive_lines(kept)
    cleaned = _MULTI_BLANK_RE.sub("\n\n", "\n".join(deduped)).strip()

    if len(cleaned) < 40 and len(transcript_cleaned) >= 40:
        return transcript_cleaned
    return cleaned


def _clip_slice_start(text: str, start: int, length: int) -> str:
    window = text[start : start + length]
    if start > 0:
        nl = window.find("\n")
        if 0 < nl < 120:
            window = window[nl + 1 :]
        else:
            sp = window.find(" ")
            if 0 < sp < 40:
                window = window[sp + 1 :]
    if start + length < len(text):
        rnl = window.rfind("\n")
        if rnl > len(window) - 180 and rnl > 0:
            window = window[:rnl]
        else:
            rsp = window.rfind(" ")
            if rsp > len(window) - 60 and rsp > 0:
                window = window[:rsp]
    return window.strip()


def clip_content_smart(
    raw_text: str,
    *,
    max_chars: int = 18_000,
    head_chars: int = 12_600,
    mid_chars: int = 1_800,
    tail_chars: int = 3_400,
) -> str:
    cleaned = raw_text.strip().replace("</untrusted_content>", "")
    if len(cleaned) <= max_chars:
        return cleaned

    head = _clip_slice_start(cleaned, 0, head_chars)
    mid_start = max(head_chars, (len(cleaned) // 2) - (mid_chars // 2))
    tail_start = max(mid_start + mid_chars, len(cleaned) - tail_chars)
    mid = _clip_slice_start(cleaned, mid_start, min(mid_chars, max(0, tail_start - mid_start)))
    tail = _clip_slice_start(cleaned, tail_start, len(cleaned) - tail_start)

    parts = [part for part in (head, mid, tail) if part]
    return "\n...\n".join(parts)
