import { prisma } from "@/lib/prisma";
import { contentToHtml } from "@/lib/roadmap/content-utils";
import { htmlToMarkdown } from "@/packages/cgent-mcp/src/markdown";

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

function buildPublicLessonMarkdown(
  title: string,
  description: string | null,
  sanitizedHtml: string,
  sources: PublicLessonSourceDto[]
): string {
  // The MCP converter keeps code fences, tables, inline code and callouts
  const body = htmlToMarkdown(sanitizedHtml);
  const parts = [`# ${title}`];
  if (description) parts.push("", `> ${description}`);
  if (body) parts.push("", body);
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
    markdown: buildPublicLessonMarkdown(row.title, row.description ?? null, cleanHtml, sources),
    updatedAt: row.updatedAt.toISOString(),
    sources,
  };
}
