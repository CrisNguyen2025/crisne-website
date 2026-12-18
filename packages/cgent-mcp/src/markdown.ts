import { marked } from "marked";
import sanitizeHtml from "sanitize-html";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROVENANCE_MARKER_RE =
  /<span\b[^>]*\bdata-provenance-ref\s*=\s*["']([^"']+)["'][^>]*>\s*<\/span>/gi;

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
  return decodeHtmlEntities(html.replace(/<[^<>]+>/g, "")).trim();
}

/**
 * Inline HTML → Markdown for the htmlToMarkdown pipeline: keeps <code> as backticks and leaves
 * entities encoded, so `&lt;Suspense&gt;` survives the final tag strip and is decoded exactly once.
 */
function inlineToMarkdown(html: string): string {
  return html
    .replace(
      /<code\b[^>]*>([\s\S]*?)<\/code>/gi,
      (_m, inner: string) => `\`${inner.replace(/<[^<>]+>/g, "")}\``
    )
    .replace(/<[^<>]+>/g, "")
    .trim();
}

function linksAndEmphasisToMarkdown(html: string): string {
  return html
    .replace(
      /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_m, href: string, text: string) => {
        const label = inlineToMarkdown(text) || href;
        return `[${label}](${href})`;
      }
    )
    .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, "**$1**")
    .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, "*$1*");
}

function trimTrailingNewlines(input: string): string {
  let end = input.length;
  while (end > 0 && input[end - 1] === "\n") {
    end -= 1;
  }
  return input.slice(0, end);
}

export function normalizeHeadingKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function formatCalloutMarkdown(kind: string, inner: string): string {
  const label = kind.toUpperCase();
  const lines = inlineToMarkdown(linksAndEmphasisToMarkdown(inner))
    .split(/\n+/)
    .map((l) => `> ${l.trim()}`)
    .filter((l) => l !== ">");
  return `\n\n> [!${label}]\n${lines.join("\n")}\n\n`;
}

export function extractProvenanceMarkerKeys(
  html: string | null | undefined
): string[] {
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
  return html.replace(
    /<table\b[^>]*>([\s\S]*?)<\/table>/gi,
    (_m, tableInner: string) => {
      const rows: string[][] = [];
      for (const rowMatch of tableInner.matchAll(
        /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
      )) {
        const cells: string[] = [];
        for (const cellMatch of rowMatch[1].matchAll(
          /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi
        )) {
          cells.push(
            inlineToMarkdown(linksAndEmphasisToMarkdown(cellMatch[1]))
              .replace(/\|/g, "\\|")
              .replace(/\s+/g, " ")
          );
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
    }
  );
}

function convertCodeAndCallouts(html: string): {
  text: string;
  blocks: string[];
} {
  const blocks: string[] = [];
  const stash = (md: string): string => {
    const idx = blocks.length;
    blocks.push(md);
    return `\n@@CGENT_BLOCK_${idx}@@\n`;
  };

  let out = html.replace(
    /<pre\b([^<>]*)>([\s\S]*?)<\/pre>/gi,
    (_m, preAttrs: string, preInner: string) => {
      const codeMatch = /^\s*<code\b([^<>]*)>([\s\S]*?)<\/code>\s*$/i.exec(
        preInner
      );
      const attrs = codeMatch ? codeMatch[1] : "";
      const codeBody = codeMatch ? codeMatch[2] : preInner;
      // The Lexical editor writes the language on <pre data-language>, Markdown on <code class="language-x">
      const langMatch =
        /language-([a-z0-9_+-]+)/i.exec(attrs) ??
        /\bdata-language=["']([a-z0-9_+-]+)["']/i.exec(preAttrs);
      const lang = langMatch ? langMatch[1] : "";
      const raw = trimTrailingNewlines(
        decodeHtmlEntities(
          codeBody.replace(/<br\s*\/?>/gi, "\n").replace(/<[^<>]+>/g, "")
        )
      );
      return stash(`\n\`\`\`${lang}\n${raw}\n\`\`\`\n`);
    }
  );

  out = out.replace(
    /<blockquote\b[^>]*\bdata-callout-type=["'](success|info|warning|error)["'][^>]*>([\s\S]*?)<\/blockquote>/gi,
    (_m, kind: string, inner: string) => formatCalloutMarkdown(kind, inner)
  );

  out = out.replace(
    /<div\b[^>]*class=["'][^"']*callout-(success|info|warning|error)[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*(?:<\/div>)?/gi,
    (_m, kind: string, inner: string) => formatCalloutMarkdown(kind, inner)
  );

  return { text: out, blocks };
}

function convertInlineAndBlocks(input: string): string {
  let md = input;
  md = md.replace(
    /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi,
    (_m, level: string, inner: string) => {
      const hashes = "#".repeat(Number(level));
      return `\n\n${hashes} ${inlineToMarkdown(inner)}\n\n`;
    }
  );
  md = linksAndEmphasisToMarkdown(md);
  md = md.replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, (code) =>
    inlineToMarkdown(code)
  );
  md = md.replace(
    /<li\b[^>]*>([\s\S]*?)<\/li>/gi,
    (_m, inner: string) => `\n- ${inlineToMarkdown(inner)}`
  );
  md = md.replace(
    /<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi,
    (_m, inner: string) => {
      const clean = inlineToMarkdown(inner);
      return clean ? `\n\n> ${clean.replace(/\n/g, "\n> ")}\n\n` : "";
    }
  );
  md = md.replace(/<hr\s*\/?>/gi, "\n\n---\n\n");
  md = md.replace(/<br\s*\/?>/gi, "\n");
  md = md.replace(/<\/(?:p|div|section|ul|ol)>/gi, "\n\n");
  md = md.replace(/<[^<>]+>/g, "");
  return decodeHtmlEntities(md);
}

/** Convert CGent Lesson HTML into token-efficient Markdown while optionally preserving Provenance markers. */
export function htmlToMarkdown(
  html: string | null | undefined,
  options?: { annotateProvenance?: boolean }
): string {
  if (!html || !html.trim()) return "";

  let working = html.replace(PROVENANCE_MARKER_RE, (_m, key: string) =>
    options?.annotateProvenance ? ` [prov:${key.slice(0, 8)}]` : ""
  );
  const stashed = convertCodeAndCallouts(working);
  working = convertTablesToMarkdown(stashed.text);
  working = convertInlineAndBlocks(working);

  for (let idx = 0; idx < stashed.blocks.length; idx += 1) {
    working = working.replace(`@@CGENT_BLOCK_${idx}@@`, stashed.blocks[idx]);
  }

  return working.replace(/\n{3,}/g, "\n\n").trim();
}

function normalizeRenderedHeadings(html: string, lessonTitle?: string): string {
  const preBlocks: string[] = [];
  let working = html.replace(/<pre\b[\s\S]*?<\/pre>/gi, (pre) => {
    const idx = preBlocks.length;
    preBlocks.push(pre);
    return `@@CGENT_PRE_${idx}@@`;
  });

  if (lessonTitle?.trim()) {
    const titleKey = normalizeHeadingKey(lessonTitle);
    working = working.replace(
      /^\s*<h1\b[^>]*>([\s\S]*?)<\/h1>\s*/i,
      (full, inner: string) =>
        normalizeHeadingKey(stripTags(inner)) === titleKey ? "" : full
    );
  }

  if (/<h1\b/i.test(working)) {
    working = working.replace(
      /<h([1-5])(\b[^>]*)>([\s\S]*?)<\/h\1>/gi,
      (_m, lvl: string, attrs: string, inner: string) => {
        const nextLevel = Number(lvl) + 1;
        return `<h${nextLevel}${attrs}>${inner}</h${nextLevel}>`;
      }
    );
  }

  for (let idx = 0; idx < preBlocks.length; idx += 1) {
    working = working.replace(`@@CGENT_PRE_${idx}@@`, preBlocks[idx]);
  }
  return working;
}

/** Convert Markdown written by an IDE Coding Agent into sanitized CGent Lesson HTML. */
export function markdownToLessonHtml(
  markdown: string,
  options?: { lessonTitle?: string }
): string {
  const trimmed = markdown.trim();
  if (!trimmed) return "";

  const rendered = marked.parse(trimmed, {
    async: false,
    gfm: true,
    breaks: false,
  }) as string;
  const headingNormalized = normalizeRenderedHeadings(
    rendered,
    options?.lessonTitle
  );
  const withCallouts = headingNormalized.replace(
    /<blockquote>([\s\S]*?)<\/blockquote>/gi,
    (full, quoteInner: string) => {
      const marker =
        /^\s*<p>\s*\[!(INFO|WARNING|ERROR|SUCCESS|NOTE|TIP)\][ \t]*/i.exec(
          quoteInner
        );
      if (!marker) return full;
      const upper = marker[1].toUpperCase();
      const mapped =
        upper === "NOTE" || upper === "TIP" ? "info" : upper.toLowerCase();
      let rest = quoteInner.slice(marker[0].length);
      if (rest.startsWith("\n")) rest = rest.slice(1);
      else rest = rest.replace(/^<br\s*\/?>/i, "");
      const cleanedRest = rest.replace(/^\s*<\/p>\s*/i, "");
      const body = /^<(?:p|ul|ol|pre|div)\b/i.test(cleanedRest)
        ? cleanedRest
        : `<p>${cleanedRest}`;
      return `<blockquote data-callout-type="${mapped}" class="callout callout-${mapped}">${body}</blockquote>`;
    }
  );

  // Lexical reads a code block's language only from <pre data-language>, so a web edit keeps it
  const withPreLanguage = withCallouts.replace(
    /<pre>(\s*<code\b[^<>]*\bclass=["'][^"']*\blanguage-([a-z0-9_+-]+))/gi,
    (_m, codeOpen: string, lang: string) => `<pre data-language="${lang}">${codeOpen}`
  );

  return sanitizeHtml(withPreLanguage, {
    allowedTags: ALLOWED_LESSON_TAGS,
    allowedAttributes: {
      a: ["href", "target", "rel"],
      pre: ["data-language"],
      code: ["class"],
      div: ["class"],
      blockquote: ["data-callout-type", "class"],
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

function escapeBasicHtmlText(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function locateMatchingH2Span(
  html: string,
  targetHeading: string
): { headingEnd: number; bodyEnd: number } | null {
  const wanted = normalizeHeadingKey(targetHeading);
  if (!wanted || !html) return null;

  const h2Matches: Array<{ end: number; key: string }> = [];
  for (const m of html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)) {
    if (m.index === undefined) continue;
    h2Matches.push({
      end: m.index + m[0].length,
      key: normalizeHeadingKey(stripTags(m[1] ?? "")),
    });
  }

  const exactIdx = h2Matches.findIndex((m) => m.key === wanted);
  const chosenIdx =
    exactIdx !== -1
      ? exactIdx
      : h2Matches.findIndex(
          (m) =>
            Boolean(m.key) && (m.key.includes(wanted) || wanted.includes(m.key))
        );
  if (chosenIdx === -1) return null;

  const afterChosen = html.slice(h2Matches[chosenIdx].end);
  const nextH2 = /<h2\b[^>]*>/i.exec(afterChosen);
  const bodyEnd =
    nextH2 && nextH2.index !== undefined
      ? h2Matches[chosenIdx].end + nextH2.index
      : html.length;
  return { headingEnd: h2Matches[chosenIdx].end, bodyEnd };
}

function stripLeadingMatchingH2(
  additionHtml: string,
  targetHeading: string
): string {
  const targetKey = normalizeHeadingKey(targetHeading);
  return additionHtml
    .replace(
      /^\s*<h2\b[^>]*>([\s\S]*?)<\/h2>\s*/i,
      (full, inner: string) =>
        normalizeHeadingKey(stripTags(inner)) === targetKey ? "" : full
    )
    .trim();
}

export function appendOrMergeLessonHtml(
  existingHtml: string,
  additionHtml: string,
  targetSectionH2?: string
): { html: string; mergedIntoH2: boolean } {
  if (targetSectionH2?.trim()) {
    const found = locateMatchingH2Span(existingHtml, targetSectionH2);
    if (found) {
      const strippedAddition = stripLeadingMatchingH2(
        additionHtml,
        targetSectionH2
      );
      if (!strippedAddition) {
        return { html: existingHtml, mergedIntoH2: true };
      }
      const head = existingHtml.slice(0, found.bodyEnd).trimEnd();
      const tail = existingHtml.slice(found.bodyEnd).trimStart();
      const merged = tail
        ? `${head}\n${strippedAddition}\n${tail}`
        : `${head}\n${strippedAddition}`;
      return { html: merged, mergedIntoH2: true };
    }
  }

  const separator = /^\s*<h2\b/i.test(additionHtml) ? "\n" : "\n<hr>\n";
  return {
    html: `${existingHtml}${separator}${additionHtml}`,
    mergedIntoH2: false,
  };
}

export function replaceH2InLessonHtml(
  existingHtml: string,
  replacementHtml: string,
  targetSectionH2: string
): {
  html: string;
  replacedH2: boolean;
  preservedMarkers: number;
  orphanedMarkers: number;
} {
  const found = locateMatchingH2Span(existingHtml, targetSectionH2);
  if (found) {
    const strippedBody = stripLeadingMatchingH2(
      replacementHtml,
      targetSectionH2
    );
    const removedSlice = existingHtml.slice(found.headingEnd, found.bodyEnd);
    const orphanedMarkers = extractProvenanceMarkerKeys(removedSlice).length;
    const head = existingHtml.slice(0, found.headingEnd).trimEnd();
    const tail = existingHtml.slice(found.bodyEnd).trimStart();
    const bodyPart = strippedBody ? `\n${strippedBody}` : "";
    const merged = tail ? `${head}${bodyPart}\n${tail}` : `${head}${bodyPart}`;
    return {
      html: merged,
      replacedH2: true,
      preservedMarkers: extractProvenanceMarkerKeys(merged).length,
      orphanedMarkers,
    };
  }

  const trimmedReplacement = replacementHtml.trim();
  const blockToAppend = /^\s*<h2\b/i.test(trimmedReplacement)
    ? trimmedReplacement
    : `<h2>${escapeBasicHtmlText(targetSectionH2.trim())}</h2>\n${trimmedReplacement}`;
  const merged = existingHtml.trim()
    ? `${existingHtml.trimEnd()}\n${blockToAppend}`
    : blockToAppend;
  return {
    html: merged,
    replacedH2: false,
    preservedMarkers: extractProvenanceMarkerKeys(merged).length,
    orphanedMarkers: 0,
  };
}
