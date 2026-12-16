import sanitizeHtml from "sanitize-html";
import { contentToHtml, withHeadingIds } from "./content-utils";
import type { DigestPrompt } from "./digest-types";

export const MAX_EXCERPT_CHARS = 480;
export const MIN_PARAGRAPH_CHARS = 20;
export const MIN_PARAGRAPH_WORDS = 3;

const ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&amp;": "&",
  "&ndash;": "–",
  "&mdash;": "—",
  "&rarr;": "→",
  "&larr;": "←",
  "&harr;": "↔",
  "&hellip;": "…",
  "&lsquo;": "‘",
  "&rsquo;": "’",
  "&ldquo;": "“",
  "&rdquo;": "”",
  "&bull;": "•",
  "&middot;": "·",
};

const ENTITY_TOKEN_RE = /&(#?\w+);/g;
const DEC_DIGITS_RE = /^\d+$/;
const HEX_DIGITS_RE = /^[0-9a-f]+$/i;
const BARE_URL_RE = /^https?:\/\/\S+$/i;
const WORD_TOKEN_RE = /[\p{L}\p{N}]+/gu;
const LEADING_CALLOUT_RE =
  /^\s*\[!(?:info|warning|error|success|note|tip|important|caution)\]\s*/i;
const PAREN_URL_RE = /\(\s*https?:\/\/[^)\s]+\s*\)/gi;
const GENERIC_HEADING_SET = new Set([
  "tong quan",
  "tong quan & bai toan",
  "tong quan va bai toan",
  "bai toan",
  "gioi thieu",
  "mo dau",
  "boi canh",
  "boi canh & tieu chi so sanh",
  "boi canh va tieu chi so sanh",
  "muc tieu",
  "muc tieu & yeu cau",
  "muc tieu va yeu cau",
  "co che hoat dong",
  "vi du",
  "vi du & ap dung thuc te",
  "vi du va ap dung thuc te",
  "ap dung thuc te",
  "luu y",
  "luu y & trade-off",
  "luu y va trade-off",
  "so sanh chi tiet",
  "cac buoc trien khai",
  "kiem thu & loi thuong gap",
  "khi nao chon phuong an nao",
  "tom tat",
  "ket luan",
  "overview",
  "introduction",
  "summary",
  "conclusion",
  "tl;dr",
  "tldr",
  "note",
  "notes",
  "example",
  "examples",
]);
const IGNORED_HEADING_SET = new Set([
  "tai lieu",
  "tai lieu tham khao",
  "nguon",
  "nguon tham khao",
  "nguon tham khao cua bai",
  "reference",
  "references",
  "bibliography",
  "further reading",
  "doc them",
  "xem them",
  "link",
  "links",
  "lien ket",
  "muc luc",
  "table of contents",
  "resource",
  "resources",
  "changelog",
  "lich su cap nhat",
]);

const SECTION_SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ["p", "blockquote", "li"],
  allowedAttributes: {},
  nonTextTags: [
    "pre",
    "table",
    "figure",
    "figcaption",
    "script",
    "style",
    "noscript",
    "template",
    "svg",
    "math",
    "iframe",
    "object",
    "embed",
  ],
};

const STRIP_ALL_TAGS_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [],
  allowedAttributes: {},
};

interface HtmlSection {
  anchor: string | null;
  heading: string | null;
  html: string;
}

function decodeNumericEntity(entity: string): string {
  const isHex = entity.toLowerCase().startsWith("&#x");
  const raw = entity.slice(isHex ? 3 : 2, -1);
  const pattern = isHex ? HEX_DIGITS_RE : DEC_DIGITS_RE;
  if (!pattern.test(raw)) return entity;
  const code = Number.parseInt(raw, isHex ? 16 : 10);
  if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff) return entity;
  if (code >= 0xd800 && code <= 0xdfff) return entity;
  if (code === 0xa0) return " ";
  return String.fromCodePoint(code);
}

function decodeEntities(text: string): string {
  return text.replace(ENTITY_TOKEN_RE, (entity) => {
    const mapped = ENTITY_MAP[entity.toLowerCase()];
    if (mapped !== undefined) return mapped;
    return entity.startsWith("&#") ? decodeNumericEntity(entity) : entity;
  });
}

function cleanPlainText(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(LEADING_CALLOUT_RE, "")
    .replace(PAREN_URL_RE, "")
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s+/g, " ")
    .replace(/ ([,.;:!?])/g, "$1")
    .trim();
}

function isAsciiDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function consumeNumberPrefixEnd(text: string): number {
  let i = 0;
  let hasDigit = false;
  while (i < text.length && isAsciiDigit(text[i])) {
    hasDigit = true;
    i += 1;
  }
  while (
    hasDigit &&
    i + 1 < text.length &&
    text[i] === "." &&
    isAsciiDigit(text[i + 1])
  ) {
    i += 1;
    while (i < text.length && isAsciiDigit(text[i])) i += 1;
  }
  return hasDigit ? i : -1;
}

function stripLeadingNumbering(text: string): string {
  const i = consumeNumberPrefixEnd(text);
  if (i <= 0 || i >= text.length) return text;
  if (text[i] !== "." && text[i] !== ")") return text;
  const rest = text.slice(i + 1).trimStart();
  return rest.length > 0 && rest.length < text.length - (i + 1) ? rest : text;
}

export function cleanDigestLabel(raw: string): string {
  let cleaned = stripLeadingNumbering(cleanPlainText(raw));
  let end = cleaned.length;
  while (end > 0 && ":·-–— ".includes(cleaned[end - 1])) {
    end -= 1;
  }
  cleaned = cleaned.slice(0, end).trim();
  return cleaned;
}

function stripTagsToText(html: string): string {
  const stripped = sanitizeHtml(html, STRIP_ALL_TAGS_OPTIONS);
  return cleanPlainText(decodeEntities(stripped));
}

function normalizeHeadingForIgnore(heading: string): string {
  const folded = heading
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
  let end = folded.length;
  while (end > 0 && ".:!?".includes(folded[end - 1])) {
    end -= 1;
  }
  return folded.slice(0, end).trimEnd();
}

function isIgnoredHeading(heading: string): boolean {
  return IGNORED_HEADING_SET.has(normalizeHeadingForIgnore(heading));
}

function extractAttr(attrs: string, name: string): string | null {
  const lower = attrs.toLowerCase();
  const needle = `${name.toLowerCase()}="`;
  const idx = lower.indexOf(needle);
  if (idx < 0) return null;
  const start = idx + needle.length;
  const end = attrs.indexOf('"', start);
  return end >= start ? attrs.slice(start, end) : null;
}

function findNextHeadingTag(
  html: string,
  fromIndex: number
): {
  start: number;
  openEnd: number;
  closeStart: number;
  closeEnd: number;
  attrs: string;
} | null {
  const lower = html.toLowerCase();
  let cursor = fromIndex;

  while (cursor < html.length) {
    const h2 = lower.indexOf("<h2", cursor);
    const h3 = lower.indexOf("<h3", cursor);
    let start = -1;
    let tag = "";
    if (h2 >= 0 && (h3 < 0 || h2 <= h3)) {
      start = h2;
      tag = "h2";
    } else if (h3 >= 0) {
      start = h3;
      tag = "h3";
    } else {
      return null;
    }

    const afterTag = lower[start + 3];
    if (
      afterTag !== ">" &&
      afterTag !== " " &&
      afterTag !== "\t" &&
      afterTag !== "\n"
    ) {
      cursor = start + 3;
      continue;
    }
    const openEnd = html.indexOf(">", start + 3);
    if (openEnd < 0) return null;
    const closeToken = `</${tag}>`;
    const closeStart = lower.indexOf(closeToken, openEnd + 1);
    if (closeStart < 0) return null;

    return {
      start,
      openEnd,
      closeStart,
      closeEnd: closeStart + closeToken.length,
      attrs: html.slice(start + 3, openEnd),
    };
  }
  return null;
}

function splitHtmlSections(html: string): HtmlSection[] {
  const sections: HtmlSection[] = [];
  let cursor = 0;
  let currentAnchor: string | null = null;
  let currentHeading: string | null = null;

  while (cursor < html.length) {
    const next = findNextHeadingTag(html, cursor);
    if (!next) break;
    sections.push({
      anchor: currentAnchor,
      heading: currentHeading,
      html: html.slice(cursor, next.start),
    });
    currentAnchor = extractAttr(next.attrs, "id");
    currentHeading =
      stripTagsToText(html.slice(next.openEnd + 1, next.closeStart)) || null;
    cursor = next.closeEnd;
  }

  sections.push({
    anchor: currentAnchor,
    heading: currentHeading,
    html: html.slice(cursor),
  });
  return sections;
}

function extractTagTexts(sanitizedHtml: string, tagName: string): string[] {
  const lower = sanitizedHtml.toLowerCase();
  const openPrefix = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  const results: string[] = [];
  let cursor = 0;

  while (cursor < sanitizedHtml.length) {
    const start = lower.indexOf(openPrefix, cursor);
    if (start < 0) break;
    const afterName = lower[start + openPrefix.length];
    if (afterName !== ">" && afterName !== " ") {
      cursor = start + openPrefix.length;
      continue;
    }
    const openEnd = sanitizedHtml.indexOf(">", start + openPrefix.length);
    if (openEnd < 0) break;
    const closeStart = lower.indexOf(closeToken, openEnd + 1);
    if (closeStart < 0) break;

    const text = stripTagsToText(sanitizedHtml.slice(openEnd + 1, closeStart));
    if (text) results.push(text);
    cursor = closeStart + closeToken.length;
  }

  return results;
}

function isQualifyingParagraph(text: string): boolean {
  if (text.length < MIN_PARAGRAPH_CHARS) return false;
  if (BARE_URL_RE.test(text)) return false;
  const words = text.match(WORD_TOKEN_RE);
  return (words?.length ?? 0) >= MIN_PARAGRAPH_WORDS;
}

function truncateAtBoundary(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const minCut = Math.floor(limit * 0.6);
  const slice = text.slice(0, limit);
  const lastSpace = slice.lastIndexOf(" ");
  let cut = lastSpace >= minCut ? lastSpace : limit;
  while (cut > 0 && ",;:-–—( ".includes(slice[cut - 1])) {
    cut -= 1;
  }
  return `${slice.slice(0, Math.max(minCut, cut)).trimEnd()}…`;
}

function packExcerptParagraphs(
  paragraphs: string[]
): { excerptParagraphs: string[]; truncated: boolean } | null {
  const qualifying = paragraphs.filter(isQualifyingParagraph);
  if (qualifying.length === 0) return null;

  const picked: string[] = [];
  let remaining = MAX_EXCERPT_CHARS;
  let truncated = false;

  for (const para of qualifying.slice(0, 2)) {
    if (para.length <= remaining) {
      picked.push(para);
      remaining -= para.length + 1;
      continue;
    }
    if (picked.length === 0) {
      const sliceLimit = Math.max(MIN_PARAGRAPH_CHARS, MAX_EXCERPT_CHARS - 1);
      picked.push(truncateAtBoundary(para, sliceLimit));
      truncated = true;
    } else {
      truncated = true;
    }
    break;
  }

  if (qualifying.length > picked.length) {
    truncated = true;
  }

  return picked.length > 0 ? { excerptParagraphs: picked, truncated } : null;
}

function appendColonBullets(
  sanitized: string,
  primary: { excerptParagraphs: string[]; truncated: boolean }
): { excerptParagraphs: string[]; truncated: boolean } {
  if (
    primary.excerptParagraphs.length !== 1 ||
    !primary.excerptParagraphs[0].endsWith(":")
  ) {
    return primary;
  }
  const lead = primary.excerptParagraphs[0];
  const bullets = extractTagTexts(sanitized, "li").filter(
    (text) => isQualifyingParagraph(text) && !lead.includes(text)
  );
  if (bullets.length === 0) return primary;

  const picked = [lead];
  let remaining = MAX_EXCERPT_CHARS - lead.length - 1;
  let truncated = primary.truncated;

  for (const item of bullets.slice(0, 2)) {
    const bulletLine = `• ${item}`;
    if (bulletLine.length <= remaining) {
      picked.push(bulletLine);
      remaining -= bulletLine.length + 1;
      continue;
    }
    if (picked.length === 1 && remaining >= MIN_PARAGRAPH_CHARS + 2) {
      picked.push(truncateAtBoundary(bulletLine, remaining - 1));
    }
    truncated = true;
    break;
  }

  if (bullets.length > picked.length - 1) {
    truncated = true;
  }

  return { excerptParagraphs: picked, truncated };
}

function buildSectionExcerpt(
  sectionHtml: string
): { excerptParagraphs: string[]; truncated: boolean } | null {
  const sanitized = sanitizeHtml(sectionHtml, SECTION_SANITIZE_OPTIONS);
  if (!sanitized.trim()) return null;

  const primary = packExcerptParagraphs(extractTagTexts(sanitized, "p"));
  if (primary) return appendColonBullets(sanitized, primary);

  const fallbackBlocks = [
    ...extractTagTexts(sanitized, "blockquote"),
    ...extractTagTexts(sanitized, "li"),
  ];
  return packExcerptParagraphs(fallbackBlocks);
}

export function extractDigestPrompt(
  content: string | null | undefined,
  lessonTitle: string
): DigestPrompt | null {
  if (!content?.trim()) return null;
  const { html } = withHeadingIds(contentToHtml(content));
  const sections = splitHtmlSections(html);
  const cleanTitle = cleanDigestLabel(lessonTitle) || lessonTitle.trim();
  const normalizedTitle = normalizeHeadingForIgnore(cleanTitle);

  for (const section of sections) {
    if (!section.heading) continue;
    const cleanedHeading = cleanDigestLabel(section.heading);
    if (!cleanedHeading || isIgnoredHeading(cleanedHeading)) continue;
    const packed = buildSectionExcerpt(section.html);
    if (!packed) continue;
    const normalizedHeading = normalizeHeadingForIgnore(cleanedHeading);
    const useIntroPrompt =
      GENERIC_HEADING_SET.has(normalizedHeading) ||
      normalizedHeading === normalizedTitle;
    return {
      kind: useIntroPrompt ? "intro" : "heading",
      promptTopic: useIntroPrompt ? cleanTitle : cleanedHeading,
      excerptParagraphs: packed.excerptParagraphs,
      anchor: section.anchor,
      truncated: packed.truncated,
    };
  }

  const intro = sections.find((section) => section.heading === null);
  if (intro) {
    const packed = buildSectionExcerpt(intro.html);
    if (packed) {
      return {
        kind: "intro",
        promptTopic: cleanTitle,
        excerptParagraphs: packed.excerptParagraphs,
        anchor: null,
        truncated: packed.truncated,
      };
    }
  }

  return null;
}
