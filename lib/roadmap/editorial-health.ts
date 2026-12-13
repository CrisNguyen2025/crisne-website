import { prisma } from "@/lib/prisma";
import { extractProvenanceKeys } from "@/lib/provenance/markers";
import { isMissingTableError } from "@/lib/provenance/relations";
import { contentStats } from "@/lib/roadmap/content-utils";

const MS_PER_DAY = 86_400_000;
const OVERSIZED_PARAGRAPH_CHARS = 900;
const H2_TAG_RE = /<h2\b[^>]*>/gi;
const PARAGRAPH_BLOCK_RE = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
const HTML_TAG_RE = /<[^<>]+>/g;

export interface LessonEditorialHealth {
  wordCount: number;
  h2Count: number;
  oversizedParagraphs: number;
  provenanceCount: number;
  orphanProvenanceCount: number;
  activeContradictions: number;
  daysSinceUpdated: number;
}

export interface LessonContentMetrics {
  wordCount: number;
  h2Count: number;
  oversizedParagraphs: number;
  activeClaimKeys: Set<string>;
}

function stripParagraphText(innerHtml: string): string {
  return innerHtml
    .replace(HTML_TAG_RE, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function computeLessonContentMetrics(
  html: string | null | undefined
): LessonContentMetrics {
  if (!html) {
    return {
      wordCount: 0,
      h2Count: 0,
      oversizedParagraphs: 0,
      activeClaimKeys: new Set<string>(),
    };
  }

  const wordCount = contentStats(html).words;
  const h2Count = (html.match(H2_TAG_RE) ?? []).length;

  let oversizedParagraphs = 0;
  for (const match of html.matchAll(PARAGRAPH_BLOCK_RE)) {
    const plain = stripParagraphText(match[1] ?? "");
    if (plain.length > OVERSIZED_PARAGRAPH_CHARS) {
      oversizedParagraphs += 1;
    }
  }

  const activeClaimKeys = new Set(extractProvenanceKeys(html));
  return {
    wordCount,
    h2Count,
    oversizedParagraphs,
    activeClaimKeys,
  };
}

async function loadProvenanceKeysByLesson(
  lessonIds: string[]
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (typeof prisma.knowledgeProvenance?.findMany !== "function") {
    return map;
  }
  try {
    const rows = await prisma.knowledgeProvenance.findMany({
      where: { lessonId: { in: lessonIds } },
      select: { lessonId: true, claimRefKey: true },
    });
    const safeRows = Array.isArray(rows) ? rows : [];
    for (const row of safeRows) {
      const list = map.get(row.lessonId) ?? [];
      list.push(row.claimRefKey.toLowerCase());
      map.set(row.lessonId, list);
    }
    return map;
  } catch (error) {
    if (isMissingTableError(error, "KnowledgeProvenance")) return map;
    throw error;
  }
}

async function loadContradictionCountsByLesson(
  lessonIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (typeof prisma.knowledgeRelation?.findMany !== "function") {
    return counts;
  }
  try {
    const idSet = new Set(lessonIds);
    const rows = await prisma.knowledgeRelation.findMany({
      where: {
        relationType: "contradicts",
        status: { not: "dismissed" },
        OR: [
          { fromLessonId: { in: lessonIds } },
          { toLessonId: { in: lessonIds } },
        ],
      },
      select: { fromLessonId: true, toLessonId: true },
    });
    const safeRows = Array.isArray(rows) ? rows : [];
    for (const row of safeRows) {
      if (idSet.has(row.fromLessonId)) {
        counts.set(row.fromLessonId, (counts.get(row.fromLessonId) ?? 0) + 1);
      }
      if (idSet.has(row.toLessonId) && row.toLessonId !== row.fromLessonId) {
        counts.set(row.toLessonId, (counts.get(row.toLessonId) ?? 0) + 1);
      }
    }
    return counts;
  } catch (error) {
    if (isMissingTableError(error, "KnowledgeRelation")) return counts;
    throw error;
  }
}

function countOrphanProvenances(
  dbClaimKeys: readonly string[],
  activeClaimKeys: Set<string>
): number {
  let orphans = 0;
  for (const key of dbClaimKeys) {
    if (!activeClaimKeys.has(key)) orphans += 1;
  }
  return orphans;
}

/**
 * Computes Owner-only editorial health metrics across a Topic's Lessons in two batched DB reads.
 */
export async function loadTopicEditorialHealth(
  items: ReadonlyArray<{ id: string; content: string | null; updatedAt: Date }>,
  now = new Date()
): Promise<Map<string, LessonEditorialHealth>> {
  const result = new Map<string, LessonEditorialHealth>();
  if (items.length === 0) return result;

  const lessonIds = items.map((item) => item.id);
  const [provByLesson, contradictionsByLesson] = await Promise.all([
    loadProvenanceKeysByLesson(lessonIds),
    loadContradictionCountsByLesson(lessonIds),
  ]);

  const nowMs = now.getTime();
  for (const item of items) {
    const metrics = computeLessonContentMetrics(item.content);
    const provKeys = provByLesson.get(item.id) ?? [];
    const daysSinceUpdated = Math.max(
      0,
      Math.floor((nowMs - item.updatedAt.getTime()) / MS_PER_DAY)
    );

    result.set(item.id, {
      wordCount: metrics.wordCount,
      h2Count: metrics.h2Count,
      oversizedParagraphs: metrics.oversizedParagraphs,
      provenanceCount: provKeys.length,
      orphanProvenanceCount: countOrphanProvenances(
        provKeys,
        metrics.activeClaimKeys
      ),
      activeContradictions: contradictionsByLesson.get(item.id) ?? 0,
      daysSinceUpdated,
    });
  }

  return result;
}
