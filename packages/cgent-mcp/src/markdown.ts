import { marked } from "marked";
import sanitizeHtml from "sanitize-html";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROVENANCE_MARKER_RE = /<span\b[^>]*\bdata-provenance-ref\s*=\s*["']([^"']+)["'][^>]*>\s*<\/span>/gi;

const ALLOWED_LESSON_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "code",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "li",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "a",
  "div",
  "span",
];

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, "")).trim();
}

export function extractProvenanceMarkerKeys(html: string | null | undefined): string[] {
  if (!html) return [];
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(PROVENANCE_MARKER_RE)) {
    const key = match[1].trim().toLowerCase();
    if (UUID_RE.test(key) && !seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

function convertTablesToMarkdown(html: string): string {
  return html.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableInner: string) => {
    const rows: string[][] = [];
    for (const rowMatch of tableInner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells: string[] = [];
      for (const cellMatch of rowMatch[1].matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)) {
        cells.push(stripTags(cellMatch[1]).replace(/\|/g, "\\|").replace(/\s+/g, " "));
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length === 0) return "";
    const colCount = Math.max(...rows.map((r) => r.length));
    const padRow = (r: string[]) =>
      `| ${Array.from({ length: colCount }, (_, i) => r[i] ?? "").join(" | ")} |`;
    const header = padRow(rows[0]);
    const divider = `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`;
    const body = rows.slice(1).map(padRow);
    return `\n\n${[header, divider, ...body].join("\n")}\n\n`;
  });
}

function convertCodeAndCallouts(html: string): { text: string; blocks: string[] } {
  const blocks: string[] = [];
  const stash = (md: string): string => {
    const idx = blocks.length;
    blocks.push(md);
    return `\n@@CGENT_BLOCK_${idx}@@\n`;
  };

  let out = html.replace(
    /<pre\b[^>]*>\s*(?:<code\b([^>]*)>)?([\s\S]*?)(?:<\/code>)?\s*<\/pre>/gi,
    (_m, attrs: string | undefined, codeBody: string) => {
      const langMatch = /language-([a-z0-9_+-]+)/i.exec(attrs ?? "");
      const lang = langMatch ? langMatch[1] : "";
      const raw = decodeHtmlEntities(codeBody.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(
        /\n+$/,
        ""
      );
      return stash(`\n\`\`\`${lang}\n${raw}\n\`\`\`\n`);
    }
  );

  out = out.replace(
    /<div\b[^>]*class=["'][^"']*callout-(success|info|warning|error)[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*(?:<\/div>)?/gi,
    (_m, kind: string, inner: string) => {
      const label = kind.toUpperCase();
      const lines = stripTags(inner)
        .split(/\n+/)
        .map((l) => `> ${l.trim()}`)
        .filter((l) => l !== ">");
      return `\n\n> [!${label}]\n${lines.join("\n")}\n\n`;
    }
  );

  return { text: out, blocks };
}

function convertInlineAndBlocks(input: string): string {
  let md = input;
  md = md.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => {
    const hashes = "#".repeat(Number(level));
    return `\n\n${hashes} ${stripTags(inner)}\n\n`;
  });
  md = md.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, text: string) => {
    const label = stripTags(text) || href;
    return `[${label}](${href})`;
  });
  md = md.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, "**$1**");
  md = md.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, "*$1*");
  md = md.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => `\`${stripTags(inner)}\``);
  md = md.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => `\n- ${stripTags(inner)}`);
  md = md.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const clean = stripTags(inner);
    return clean ? `\n\n> ${clean.replace(/\n/g, "\n> ")}\n\n` : "";
  });
  md = md.replace(/<hr\s*\/?>/gi, "\n\n---\n\n");
  md = md.replace(/<br\s*\/?>/gi, "\n");
  md = md.replace(/<\/(?:p|div|section|ul|ol)>/gi, "\n\n");
  md = md.replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(md);
}

/** Convert CGent Lesson HTML into token-efficient Markdown while optionally preserving Provenance markers. */
export function htmlToMarkdown(
  html: string | null | undefined,
  options?: { annotateProvenance?: boolean }
): string {
  if (!html || !html.trim()) return "";

  let working = html.replace(
    PROVENANCE_MARKER_RE,
    (_m, key: string) => (options?.annotateProvenance ? ` [prov:${key.slice(0, 8)}]` : "")
  );
  const stashed = convertCodeAndCallouts(working);
  working = convertTablesToMarkdown(stashed.text);
  working = convertInlineAndBlocks(working);

  for (let idx = 0; idx < stashed.blocks.length; idx += 1) {
    working = working.replace(`@@CGENT_BLOCK_${idx}@@`, stashed.blocks[idx]);
  }

  return working.replace(/\n{3,}/g, "\n\n").trim();
}

/** Convert Markdown written by an IDE Coding Agent into sanitized CGent Lesson HTML. */
export function markdownToLessonHtml(markdown: string): string {
  const trimmed = markdown.trim();
  if (!trimmed) return "";

  const rendered = marked.parse(trimmed, { async: false, gfm: true, breaks: false }) as string;
  const withCallouts = rendered.replace(
    /<blockquote>\s*<p>\s*\[!(INFO|WARNING|ERROR|SUCCESS|NOTE|TIP)\]\s*(?:<br\s*\/?>|\n)?([\s\S]*?)<\/blockquote>/gi,
    (_m, rawType: string, rest: string) => {
      const upper = rawType.toUpperCase();
      const mapped = upper === "NOTE" || upper === "TIP" ? "info" : upper.toLowerCase();
      return `<div class="callout callout-${mapped}"><div class="callout-content"><p>${rest}</div></div>`;
    }
  );

  return sanitizeHtml(withCallouts, {
    allowedTags: ALLOWED_LESSON_TAGS,
    allowedAttributes: {
      a: ["href", "target", "rel"],
      code: ["class"],
      div: ["class"],
      blockquote: ["data-callout-type"],
      span: ["data-provenance-ref"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", {
        target: "_blank",
        rel: "noopener noreferrer",
      }),
    },
  }).trim();
}
