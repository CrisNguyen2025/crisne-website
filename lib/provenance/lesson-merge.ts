import { escapeHtml } from "./markers";

export type DraftBlockKind = "paragraph" | "bullet_list" | "callout" | "code";
export type DraftCalloutTone = "info" | "warning" | "success" | "error";

export interface DraftBlockInput {
  kind?: DraftBlockKind;
  subheading?: string | null;
  text: string;
  items?: string[] | null;
  calloutTone?: DraftCalloutTone | null;
  language?: string | null;
  statementIds: string[];
}

export interface DraftSectionInput {
  placement: "existing_h2" | "replace_h2" | "new_h2";
  heading: string;
  blocks: DraftBlockInput[];
}

export interface H2Match {
  start: number;
  end: number;
  innerText: string;
}

const H2_TAG_RE = /<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/gi;
const NEXT_H2_OPEN_RE = /<h2(?:\s[^>]*)?>/i;
const HTML_TAG_RE = /<[a-z][\s\S]*>/i;

export function normalizeHeading(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Heading text the way findH2 compares it: tags removed, basic entities decoded. Shared with the draft preview. */
export function stripTags(html: string): string {
  return html
    .replace(/<[^<>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function findH2(html: string, heading: string): H2Match | null {
  const wanted = normalizeHeading(heading);
  if (!wanted || !html) return null;

  const matches: H2Match[] = [];
  for (const m of html.matchAll(H2_TAG_RE)) {
    if (m.index === undefined) continue;
    const innerText = stripTags(m[1] ?? "");
    matches.push({
      start: m.index,
      end: m.index + m[0].length,
      innerText,
    });
  }

  for (const match of matches) {
    if (normalizeHeading(match.innerText) === wanted) {
      return match;
    }
  }
  for (const match of matches) {
    const norm = normalizeHeading(match.innerText);
    if (norm && (norm.includes(wanted) || wanted.includes(norm))) {
      return match;
    }
  }
  return null;
}

function locateH2SectionSpan(
  html: string,
  heading: string
): { match: H2Match; bodyEnd: number } | null {
  const match = findH2(html, heading);
  if (!match) {
    return null;
  }
  const tail = html.slice(match.end);
  const nextH2 = NEXT_H2_OPEN_RE.exec(tail);
  const bodyEnd =
    nextH2 && nextH2.index !== undefined ? match.end + nextH2.index : html.length;
  return { match, bodyEnd };
}

export function insertIntoH2Section(
  html: string,
  heading: string,
  sectionHtml: string
): { html: string; found: boolean } {
  const span = locateH2SectionSpan(html, heading);
  if (!span) {
    return { html, found: false };
  }
  return {
    html: `${html.slice(0, span.bodyEnd)}${sectionHtml}${html.slice(span.bodyEnd)}`,
    found: true,
  };
}

export function replaceH2Section(
  html: string,
  heading: string,
  sectionHtml: string
): { html: string; found: boolean } {
  const span = locateH2SectionSpan(html, heading);
  if (!span) {
    return { html, found: false };
  }
  return {
    html: `${html.slice(0, span.match.end)}${sectionHtml}${html.slice(span.bodyEnd)}`,
    found: true,
  };
}

export function ensureHtml(content: string): string {
  if (!content || !content.trim()) return "";
  if (HTML_TAG_RE.test(content)) return content;
  return content
    .split(/\n\n+/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

const SAFE_CODE_LANG_RE = /^[a-z0-9+#._-]{1,24}$/i;
const VALID_CALLOUT_TONES = new Set<DraftCalloutTone>(["info", "warning", "success", "error"]);

function renderSingleDraftBlockHtml(
  block: DraftBlockInput,
  markers: string
): string {
  const kind: DraftBlockKind = block.kind ?? "paragraph";
  if (kind === "bullet_list") {
    const items = (block.items ?? []).map((it) => it.trim()).filter(Boolean);
    if (items.length > 0) {
      const listItems = items
        .map((it, idx) =>
          idx === items.length - 1
            ? `<li>${escapeHtml(it)}${markers}</li>`
            : `<li>${escapeHtml(it)}</li>`
        )
        .join("");
      return `<ul>${listItems}</ul>`;
    }
  }
  if (kind === "callout") {
    const tone: DraftCalloutTone =
      block.calloutTone && VALID_CALLOUT_TONES.has(block.calloutTone) ? block.calloutTone : "info";
    return `<blockquote data-callout-type="${tone}"><p>${escapeHtml(block.text.trim())}${markers}</p></blockquote>`;
  }
  if (kind === "code") {
    const rawLang = block.language?.trim() ?? "";
    const langAttr =
      rawLang && SAFE_CODE_LANG_RE.test(rawLang)
        ? ` class="language-${escapeHtml(rawLang.toLowerCase())}"`
        : "";
    return `<pre><code${langAttr}>${escapeHtml(block.text.trim())}</code></pre><p>${markers}</p>`;
  }
  return `<p>${escapeHtml(block.text.trim())}${markers}</p>`;
}

export function renderDraftBlocksHtml(
  blocks: readonly DraftBlockInput[],
  markerFor: (statementId: string) => string
): string {
  return blocks
    .map((block) => {
      const subheadingHtml = block.subheading?.trim()
        ? `<h3>${escapeHtml(block.subheading.trim())}</h3>`
        : "";
      const markers = block.statementIds.map((id) => markerFor(id)).join("");
      return `${subheadingHtml}${renderSingleDraftBlockHtml(block, markers)}`;
    })
    .join("");
}

export function mergeDraftIntoContent(
  existingContent: string,
  sections: readonly DraftSectionInput[],
  markerFor: (statementId: string) => string
): { html: string; relocatedSections: string[] } {
  let html = ensureHtml(existingContent);
  const relocatedSections: string[] = [];

  for (const section of sections) {
    const blocksHtml = renderDraftBlocksHtml(section.blocks, markerFor);
    if (section.placement === "existing_h2" || section.placement === "replace_h2") {
      const updated =
        section.placement === "replace_h2"
          ? replaceH2Section(html, section.heading, blocksHtml)
          : insertIntoH2Section(html, section.heading, blocksHtml);
      if (updated.found) {
        html = updated.html;
        continue;
      }
      relocatedSections.push(section.heading);
    }
    html = `${html}<h2>${escapeHtml(section.heading.trim())}</h2>${blocksHtml}`;
  }

  return { html, relocatedSections };
}
