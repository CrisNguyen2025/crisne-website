import sanitizeHtml from "sanitize-html";
import { contentToHtml, withHeadingIds } from "./content-utils";
import { DIGEST_FACETS } from "./digest-facets";
import type { DigestBlock, DigestFacet, DigestPrompt } from "./digest-types";

const MAX_EXCERPT_CHARS = 480;
const MIN_PARAGRAPH_CHARS = 20;
const MIN_PARAGRAPH_WORDS = 3;
const MAX_TEXT_BLOCKS = 2;
const MAX_BULLET_BLOCKS = 4;
const MAX_CODE_LINES = 15;
const MAX_TABLE_ROWS = 5;
const MAX_CELL_CHARS = 160;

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

// Xét theo thứ tự này: một tiêu đề có thể khớp nhiều nhóm.
const FACET_PHRASES: readonly (readonly [DigestFacet, readonly string[]])[] = [
  [
    "limits",
    ["luu y", "trade off", "khi nao", "kiem thu", "loi thuong gap", "bay"],
  ],
  ["practice", ["vi du", "ap dung", "cac buoc"]],
  ["mechanism", ["co che", "so sanh chi tiet", "hoat dong"]],
  ["overview", ["tong quan", "boi canh", "muc tieu", "ban chat", "bai toan"]],
];

const FACET_QUESTIONS: Record<DigestFacet, (title: string) => string> = {
  overview: (title) => `${title} giải quyết việc gì?`,
  mechanism: (title) => `${title} chạy thế nào?`,
  practice: (title) => `${title} áp dụng ra sao?`,
  limits: (title) => `${title}: khi nào dễ sai?`,
};

const BLOCK_SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "blockquote",
    "li",
    "pre",
    "table",
    "tr",
    "th",
    "td",
    "br",
  ],
  allowedAttributes: {},
  // Lexical lưu khối code là <code class="block">, không có <pre> bọc ngoài
  transformTags: {
    code: (tagName, attribs) => ({
      tagName: attribs.class?.split(" ").includes("block") ? "pre" : tagName,
      attribs: {},
    }),
  },
  nonTextTags: [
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
  isH2: boolean;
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

function cleanDigestLabel(raw: string): string {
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
  isH2: boolean;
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
      isH2: tag === "h2",
    };
  }
  return null;
}

function splitHtmlSections(html: string): HtmlSection[] {
  const sections: HtmlSection[] = [];
  let cursor = 0;
  let currentAnchor: string | null = null;
  let currentHeading: string | null = null;
  let currentIsH2 = false;

  while (cursor < html.length) {
    const next = findNextHeadingTag(html, cursor);
    if (!next) break;
    sections.push({
      isH2: currentIsH2,
      anchor: currentAnchor,
      heading: currentHeading,
      html: html.slice(cursor, next.start),
    });
    currentAnchor = extractAttr(next.attrs, "id");
    currentIsH2 = next.isH2;
    currentHeading =
      stripTagsToText(html.slice(next.openEnd + 1, next.closeStart)) || null;
    cursor = next.closeEnd;
  }

  sections.push({
    isH2: currentIsH2,
    anchor: currentAnchor,
    heading: currentHeading,
    html: html.slice(cursor),
  });
  return sections;
}

const CLOSERS: Record<string, readonly string[]> = {
  p: ["</p>"],
  // Danh sách lồng nhau: dừng ở mục con để không gộp chữ hai cấp
  li: ["</li>", "<li>", "<pre>", "<table>"],
  blockquote: ["</blockquote>", "<p>", "<li>", "<pre>", "<table>"],
  pre: ["</pre>"],
  table: ["</table>"],
};

function earliestIndex(
  html: string,
  tokens: readonly string[],
  from: number
): number {
  let best = html.length;
  for (const token of tokens) {
    const found = html.indexOf(token, from);
    if (found >= 0 && found < best) best = found;
  }
  return best;
}

function codeText(html: string): string {
  const stripped = sanitizeHtml(
    html.replaceAll("<br />", "\n"),
    STRIP_ALL_TAGS_OPTIONS
  );
  return decodeEntities(stripped)
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/^\n+/, "")
    .trimEnd();
}

function tableBlock(html: string): DigestBlock | null {
  const rows = html.split("<tr>").slice(1);
  const cells = rows.map((row) =>
    row
      .split(/<t[hd]>/)
      .slice(1)
      .map((cell) => truncateAtBoundary(stripTagsToText(cell), MAX_CELL_CHARS))
  );
  const hasHeader = rows[0]?.includes("<th>") ?? false;
  const body = (hasHeader ? cells.slice(1) : cells).filter((row) =>
    row.some(Boolean)
  );
  if (body.length === 0) return null;
  return { kind: "table", header: hasHeader ? cells[0] : [], rows: body };
}

function toBlock(tag: string, inner: string): DigestBlock | null {
  if (tag === "table") return tableBlock(inner);
  const text = tag === "pre" ? codeText(inner) : stripTagsToText(inner);
  if (!text) return null;
  if (tag === "pre") return { kind: "code", text };
  return { kind: tag === "li" ? "bullet" : "text", text };
}

/** Các khối theo đúng thứ tự trong mục, chưa cắt bớt. */
function readBlocks(sectionHtml: string): DigestBlock[] {
  const html = sanitizeHtml(sectionHtml, BLOCK_SANITIZE_OPTIONS);
  const blocks: DigestBlock[] = [];
  const opener = /<(p|li|blockquote|pre|table)>/g;
  let match = opener.exec(html);
  while (match) {
    const tag = match[1];
    const end = earliestIndex(html, CLOSERS[tag], opener.lastIndex);
    const block = toBlock(tag, html.slice(opener.lastIndex, end));
    if (block) blocks.push(block);
    opener.lastIndex = end;
    match = opener.exec(html);
  }
  return blocks;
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

function clampBlock(block: DigestBlock): {
  block: DigestBlock;
  clipped: boolean;
} {
  if (block.kind === "table") {
    return {
      block: { ...block, rows: block.rows.slice(0, MAX_TABLE_ROWS) },
      clipped: block.rows.length > MAX_TABLE_ROWS,
    };
  }
  const lines = block.text.split("\n");
  return {
    block: { ...block, text: lines.slice(0, MAX_CODE_LINES).join("\n") },
    clipped: lines.length > MAX_CODE_LINES,
  };
}

const isLead = (block: DigestBlock | undefined) =>
  block?.kind === "text" && block.text.endsWith(":");

/**
 * Chọn khối để hiện ở mặt đáp án: chữ tối đa 480 ký tự, một khối code, một bảng.
 * Câu dẫn kết thúc bằng ":" chỉ giữ khi khối nó dẫn tới cũng được giữ.
 */
function pickBlocks(
  source: DigestBlock[]
): { blocks: DigestBlock[]; truncated: boolean } | null {
  const picked = new Map<number, DigestBlock>();
  const count = { text: 0, bullet: 0, code: 0, table: 0 };
  let remaining = MAX_EXCERPT_CHARS;
  let truncated = false;

  source.forEach((block, i) => {
    if (block.kind === "code" || block.kind === "table") {
      if (count[block.kind] > 0) {
        truncated = true;
        return;
      }
      const result = clampBlock(block);
      count[block.kind] += 1;
      truncated ||= result.clipped;
      picked.set(i, result.block);
      return;
    }
    const isListLed =
      block.kind === "bullet" &&
      (picked.get(i - 1)?.kind === "bullet" || isLead(picked.get(i - 1)));
    if (!isListLed && !isQualifyingParagraph(block.text)) return;
    const isFull =
      block.kind === "text"
        ? count.text >= MAX_TEXT_BLOCKS
        : count.bullet >= MAX_BULLET_BLOCKS;
    if (isFull || remaining < MIN_PARAGRAPH_CHARS) {
      truncated = true;
      return;
    }
    const text = truncateAtBoundary(block.text, remaining - 1);
    truncated ||= text !== block.text;
    remaining -= text.length + 1;
    count[block.kind] += 1;
    picked.set(i, { kind: block.kind, text });
  });

  const kept = [...picked].filter(([i, block]) => {
    const hasTarget = picked.has(i + 1) && picked.get(i + 1)?.kind !== "text";
    if (!isLead(block) || hasTarget || picked.size === 1) return true;
    truncated = true;
    return false;
  });
  const blocks = kept.map(([, block]) => block);
  return blocks.length > 0 ? { blocks, truncated } : null;
}

function buildTextPrompt(
  section: HtmlSection,
  topic: string
): DigestPrompt | null {
  const packed = pickBlocks(readBlocks(section.html));
  if (!packed?.blocks.some((b) => b.kind === "text" || b.kind === "bullet"))
    return null;
  return {
    facet: null,
    question: `Bạn còn nhớ gì về ${topic}?`,
    blocks: packed.blocks,
    anchor: section.anchor,
    truncated: packed.truncated,
  };
}

/** Bài không có mục nào nhận ra được: lấy mục đầu tiên có chữ. */
function firstReadablePrompt(
  sections: HtmlSection[],
  cleanTitle: string
): DigestPrompt | null {
  for (const section of sections) {
    const heading = section.heading ? cleanDigestLabel(section.heading) : "";
    if (!heading || isIgnoredHeading(heading)) continue;
    const isGeneric = GENERIC_HEADING_SET.has(
      normalizeHeadingForIgnore(heading)
    );
    const prompt = buildTextPrompt(section, isGeneric ? cleanTitle : heading);
    if (prompt) return prompt;
  }
  const intro = sections.find((section) => section.heading === null);
  return intro ? buildTextPrompt(intro, cleanTitle) : null;
}

function facetOfHeading(heading: string): DigestFacet | null {
  const cleaned = cleanDigestLabel(heading);
  if (!cleaned || isIgnoredHeading(cleaned)) return null;
  const words = normalizeHeadingForIgnore(cleaned)
    .split(/[^a-z0-9]+/)
    .join(" ");
  const padded = ` ${words} `;
  const match = FACET_PHRASES.find(([, phrases]) =>
    phrases.some((phrase) => padded.includes(` ${phrase} `))
  );
  return match ? match[0] : null;
}

export interface DigestFacetSource {
  prompt: DigestPrompt;
  // Mọi anchor và chữ thuộc mặt này, để biết một câu hỏi thuộc mặt nào
  anchors: string[];
  text: string;
}

/** Mỗi H2 cùng các mục con của nó. Phần trước H2 đầu tiên bị bỏ. */
function groupByH2(sections: HtmlSection[]): HtmlSection[][] {
  const groups: HtmlSection[][] = [];
  for (const section of sections) {
    if (section.isH2) groups.push([section]);
    else groups.at(-1)?.push(section);
  }
  return groups;
}

/**
 * Các mặt hỏi được của một Lesson, theo thứ tự vòng hỏi. Bài không nhận ra mặt nào
 * trả về một phần tử có `facet = null`, bài không có gì để hỏi trả về mảng rỗng.
 */
export function extractDigestFacets(
  content: string | null | undefined,
  lessonTitle: string
): DigestFacetSource[] {
  if (!content?.trim()) return [];
  const { html } = withHeadingIds(contentToHtml(content));
  const sections = splitHtmlSections(html);
  const title = cleanDigestLabel(lessonTitle) || lessonTitle.trim();
  const found = new Map<
    DigestFacet,
    { prompt: DigestPrompt | null; anchors: string[]; text: string }
  >();

  for (const group of groupByH2(sections)) {
    const [head] = group;
    const facet = facetOfHeading(head.heading ?? "");
    if (!facet) continue;
    const body = group.map((section) => section.html).join("");
    const entry = found.get(facet) ?? { prompt: null, anchors: [], text: "" };
    const packed = entry.prompt ? null : pickBlocks(readBlocks(body));
    if (packed) {
      entry.prompt = {
        facet,
        question: FACET_QUESTIONS[facet](title),
        ...packed,
        anchor: head.anchor,
      };
    }
    entry.anchors.push(...group.flatMap((s) => s.anchor ?? []));
    entry.text += ` ${stripTagsToText(body)}`;
    found.set(facet, entry);
  }

  const facets = DIGEST_FACETS.flatMap((facet) => {
    const entry = found.get(facet);
    return entry?.prompt ? [{ ...entry, prompt: entry.prompt }] : [];
  });
  if (facets.length > 0) return facets;
  const fallback = firstReadablePrompt(sections, title);
  return fallback ? [{ prompt: fallback, anchors: [], text: "" }] : [];
}
