import { prisma } from "@/lib/prisma";
import { contentToHtml } from "@/lib/roadmap/content-utils";

export interface PublicLessonSourceDto {
  sourceName: string;
  sourceTitle: string;
  url: string;
}

/** Read-only public allowlist view of a Lesson behind a `/p/<token>` link (ADR-0022). */
export interface PublicLessonDto {
  title: string;
  description: string | null;
  topicTitle: string;
  section: string | null;
  html: string;
  markdown: string;
  updatedAt: string;
  sources: PublicLessonSourceDto[];
}

const PROVENANCE_SPAN_RE =
  /<span\b[^>]*data-provenance-ref=(?:"[^"]*"|'[^']*')[^>]*>\s*<\/span>/gi;
const PROVENANCE_ATTR_RE = /\bdata-provenance-ref\s*=\s*(?:"[^"]*"|'[^']*')/gi;

export function stripProvenanceMarkers(html: string): string {
  return html
    .replace(PROVENANCE_SPAN_RE, "")
    .replace(PROVENANCE_ATTR_RE, "")
    .replace(/<p>\s*<\/p>/gi, "");
}

function toSafeHttpHref(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function extractHrefAttr(attrs: string): string {
  const dqIndex = attrs.indexOf('href="');
  if (dqIndex !== -1) {
    const end = attrs.indexOf('"', dqIndex + 6);
    if (end !== -1) return attrs.slice(dqIndex + 6, end);
  }
  const sqIndex = attrs.indexOf("href='");
  if (sqIndex !== -1) {
    const end = attrs.indexOf("'", sqIndex + 6);
    if (end !== -1) return attrs.slice(sqIndex + 6, end);
  }
  return "";
}

function htmlToPublicMarkdown(
  title: string,
  description: string | null,
  sanitizedHtml: string,
  sources: PublicLessonSourceDto[]
): string {
  const textBody = sanitizedHtml
    .replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, "\n# $1\n")
    .replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, "\n## $1\n")
    .replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi, "\n### $1\n")
    .replace(/<h4\b[^>]*>([\s\S]*?)<\/h4>/gi, "\n#### $1\n")
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, label: string) => {
      const href = extractHrefAttr(attrs);
      return href ? `[${label}](${href})` : label;
    })
    .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, "**$1**")
    .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, "*$1*")
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, "- $1\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|ul|ol|blockquote|pre)>/gi, "\n\n")
    .replace(/<[^>]{1,500}>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const parts = [`# ${title}`];
  if (description) parts.push("", `> ${description}`);
  if (textBody) parts.push("", textBody);
  if (sources.length > 0) {
    parts.push(
      "",
      "## Nguồn tham khảo",
      "",
      ...sources.map((src) => `- [${src.sourceTitle}](${src.url}) (${src.sourceName})`)
    );
  }
  return parts.join("\n").trim();
}

export async function loadPublicLesson(roadmapItemId: string): Promise<PublicLessonDto | null> {
  const [row, provenanceRows] = await Promise.all([
    prisma.roadmapItem.findUnique({
      where: { id: roadmapItemId },
      select: {
        title: true,
        description: true,
        section: true,
        content: true,
        updatedAt: true,
        roadmap: { select: { title: true } },
      },
    }),
    prisma.knowledgeProvenance.findMany({
      where: { lessonId: roadmapItemId },
      select: {
        sourceName: true,
        sourceUrl: true,
        sourceTitle: true,
      },
      orderBy: { collectedAt: "asc" },
    }),
  ]);

  if (!row) return null;

  const rawHtml = contentToHtml(row.content ?? "");
  const cleanHtml = stripProvenanceMarkers(rawHtml);

  const seenUrls = new Set<string>();
  const sources: PublicLessonSourceDto[] = [];
  for (const prov of provenanceRows) {
    const safeUrl = toSafeHttpHref(prov.sourceUrl);
    if (!safeUrl || seenUrls.has(safeUrl)) continue;
    seenUrls.add(safeUrl);
    sources.push({
      sourceName: prov.sourceName,
      sourceTitle: prov.sourceTitle,
      url: safeUrl,
    });
  }

  return {
    title: row.title,
    description: row.description ?? null,
    topicTitle: row.roadmap.title,
    section: row.section ?? null,
    html: cleanHtml,
    markdown: htmlToPublicMarkdown(row.title, row.description ?? null, cleanHtml, sources),
    updatedAt: row.updatedAt.toISOString(),
    sources,
  };
}
