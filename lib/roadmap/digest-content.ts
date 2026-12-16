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
};

const ENTITY_RE = /&(?:nbsp|lt|gt|quot|amp|#39|#x27);/gi;
const BARE_URL_RE = /^https?:\/\/\S+$/i;
const WORD_TOKEN_RE = /[\p{L}\p{N}]+/gu;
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

function decodeEntities(text: string): string {
  return text.replace(ENTITY_RE, (entity) => ENTITY_MAP[entity.toLowerCase()] ?? entity);
}

function stripTagsToText(html: string): string {
  const stripped = sanitizeHtml(html, STRIP_ALL_TAGS_OPTIONS);
  return decodeEntities(stripped).replace(/\s+/g, " ").trim();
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
): { start: number; openEnd: number; closeStart: number; closeEnd: number; attrs: string } | null {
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
    if (afterTag !== ">" && afterTag !== " " && afterTag !== "\t" && afterTag !== "\n") {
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
    currentHeading = stripTagsToText(html.slice(next.openEnd + 1, next.closeStart)) || null;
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
      picked.push(`${para.slice(0, sliceLimit).trimEnd()}…`);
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

function buildSectionExcerpt(
  sectionHtml: string
): { excerptParagraphs: string[]; truncated: boolean } | null {
  const sanitized = sanitizeHtml(sectionHtml, SECTION_SANITIZE_OPTIONS);
  if (!sanitized.trim()) return null;

  const primary = packExcerptParagraphs(extractTagTexts(sanitized, "p"));
  if (primary) return primary;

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

  for (const section of sections) {
    if (!section.heading || isIgnoredHeading(section.heading)) continue;
    const packed = buildSectionExcerpt(section.html);
    if (!packed) continue;
    return {
      kind: "heading",
      promptTopic: section.heading,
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
        promptTopic: lessonTitle.trim(),
        excerptParagraphs: packed.excerptParagraphs,
        anchor: null,
        truncated: packed.truncated,
      };
    }
  }

  return null;
}
