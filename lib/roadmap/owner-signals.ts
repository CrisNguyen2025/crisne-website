import { prisma } from "@/lib/prisma";
import { isMissingTableError } from "@/lib/provenance/relations";

const MS_PER_DAY = 86_400_000;
export const STALE_LEARNING_DAYS = 14;
const DUE_REVIEW_PREVIEW_LIMIT = 5;

function buildTopicScope(topicSlug?: string) {
  return topicSlug ? { roadmap: { slug: topicSlug } } : {};
}

export function buildDueReviewWhere(topicSlug: string | undefined, now: Date) {
  return {
    status: "known" as const,
    nextReviewAt: { lte: now },
    ...buildTopicScope(topicSlug),
  };
}

export function buildUnscheduledKnownWhere(topicSlug: string | undefined) {
  return {
    status: "known" as const,
    nextReviewAt: null,
    ...buildTopicScope(topicSlug),
  };
}

export function buildUpcomingReviewWhere(topicSlug: string | undefined, now: Date) {
  return {
    status: "known" as const,
    nextReviewAt: { gt: now },
    ...buildTopicScope(topicSlug),
  };
}

export function buildStaleLearningWhere(topicSlug: string | undefined, now: Date) {
  const staleCutoff = new Date(now.getTime() - STALE_LEARNING_DAYS * MS_PER_DAY);
  return {
    status: "learning" as const,
    OR: [
      { statusUpdatedAt: { lte: staleCutoff } },
      { statusUpdatedAt: null, updatedAt: { lte: staleCutoff } },
    ],
    ...buildTopicScope(topicSlug),
  };
}

export interface OwnerDueReviewLessonDto {
  id: string;
  slug: string;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  nextReviewAt: string;
}

export interface OwnerContradictionSignalDto {
  lessonId: string;
  lessonSlug: string;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  relatedLessonId: string;
  relatedLessonSlug: string;
  relatedTitle: string;
  status: string;
  note: string | null;
}

export interface OwnerPrerequisiteEdgeDto {
  prerequisiteLessonId: string;
  prerequisiteSlug: string;
  prerequisiteTitle: string;
  prerequisiteRoadmapSlug: string;
  prerequisiteStatus: string;
  dependentLessonId: string;
}

export interface OwnerActionSignalsDto {
  contradicts: OwnerContradictionSignalDto[];
  contradictsCount: number;
  prerequisiteIds: string[];
  prerequisiteEdges?: OwnerPrerequisiteEdgeDto[];
  pendingNewsCount: number;
  stagedNewsCount: number;
  dueReviewCount: number;
  dueReviewLessons: OwnerDueReviewLessonDto[];
  staleLearningCount: number;
}

const LESSON_SUMMARY_SELECT = {
  id: true,
  slug: true,
  title: true,
  section: true,
  roadmap: { select: { slug: true, title: true } },
} as const;

async function loadRelationSignals(
  topicSlug: string | undefined,
  limit: number
): Promise<{
  contradicts: OwnerContradictionSignalDto[];
  contradictsCount: number;
  prerequisiteIds: string[];
}> {
  if (typeof prisma.knowledgeRelation?.findMany !== "function") {
    return { contradicts: [], contradictsCount: 0, prerequisiteIds: [] };
  }

  const contradictWhere = {
    relationType: "contradicts",
    status: { not: "dismissed" },
    ...(topicSlug
      ? {
          OR: [
            { fromLesson: { roadmap: { slug: topicSlug } } },
            { toLesson: { roadmap: { slug: topicSlug } } },
          ],
        }
      : {}),
  };

  try {
    const countPromise =
      typeof prisma.knowledgeRelation.count === "function"
        ? prisma.knowledgeRelation.count({ where: contradictWhere })
        : Promise.resolve<number | undefined>(undefined);

    const [contradictionRows, prerequisiteRows, totalCount] = await Promise.all([
      prisma.knowledgeRelation.findMany({
        where: contradictWhere,
        include: {
          fromLesson: { select: LESSON_SUMMARY_SELECT },
          toLesson: { select: LESSON_SUMMARY_SELECT },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      prisma.knowledgeRelation.findMany({
        where: { relationType: "prerequisite", status: { not: "dismissed" } },
        select: { fromLessonId: true },
      }),
      countPromise,
    ]);

    const safeContradictionRows = Array.isArray(contradictionRows) ? contradictionRows : [];
    const safePrereqRows = Array.isArray(prerequisiteRows) ? prerequisiteRows : [];

    const contradicts: OwnerContradictionSignalDto[] = safeContradictionRows.map((row) => ({
      lessonId: row.fromLesson.id,
      lessonSlug: row.fromLesson.slug || row.fromLesson.id,
      title: row.fromLesson.title,
      roadmapSlug: row.fromLesson.roadmap.slug,
      roadmapTitle: row.fromLesson.roadmap.title,
      relatedLessonId: row.toLesson.id,
      relatedLessonSlug: row.toLesson.slug || row.toLesson.id,
      relatedTitle: row.toLesson.title,
      status: row.status,
      note: row.note ?? null,
    }));

    const contradictsCount =
      typeof totalCount === "number" ? totalCount : contradicts.length;
    const prerequisiteIds = Array.from(new Set(safePrereqRows.map((r) => r.fromLessonId)));

    return { contradicts, contradictsCount, prerequisiteIds };
  } catch (error) {
    if (isMissingTableError(error, "KnowledgeRelation")) {
      return { contradicts: [], contradictsCount: 0, prerequisiteIds: [] };
    }
    throw error;
  }
}

async function loadPrerequisiteEdges(
  limit: number
): Promise<OwnerPrerequisiteEdgeDto[]> {
  if (typeof prisma.knowledgeRelation?.findMany !== "function") return [];
  try {
    const rows = await prisma.knowledgeRelation.findMany({
      where: { relationType: "prerequisite", status: { not: "dismissed" } },
      select: {
        toLessonId: true,
        fromLesson: {
          select: {
            id: true,
            slug: true,
            title: true,
            status: true,
            roadmap: { select: { slug: true } },
          },
        },
      },
      take: limit * 4,
    });
    const safeRows = Array.isArray(rows) ? rows : [];
    return safeRows
      .filter((row) => row.fromLesson != null && row.fromLesson.roadmap != null)
      .map((row) => ({
        prerequisiteLessonId: row.fromLesson.id,
        prerequisiteSlug: row.fromLesson.slug || row.fromLesson.id,
        prerequisiteTitle: row.fromLesson.title,
        prerequisiteRoadmapSlug: row.fromLesson.roadmap.slug,
        prerequisiteStatus: row.fromLesson.status,
        dependentLessonId: row.toLessonId,
      }));
  } catch (error) {
    if (isMissingTableError(error, "KnowledgeRelation")) return [];
    throw error;
  }
}

async function loadReviewAndStaleSignals(
  topicSlug: string | undefined,
  now: Date
): Promise<{
  dueReviewCount: number;
  dueReviewLessons: OwnerDueReviewLessonDto[];
  staleLearningCount: number;
}> {
  const canCount = typeof prisma.roadmapItem?.count === "function";
  const canFindMany = typeof prisma.roadmapItem?.findMany === "function";
  if (!canCount && !canFindMany) {
    return { dueReviewCount: 0, dueReviewLessons: [], staleLearningCount: 0 };
  }

  const dueWhere = buildDueReviewWhere(topicSlug, now);
  const staleWhere = buildStaleLearningWhere(topicSlug, now);

  try {
    const [dueCountRaw, dueRowsRaw, staleCountRaw] = await Promise.all([
      canCount ? prisma.roadmapItem.count({ where: dueWhere }) : Promise.resolve(0),
      canFindMany
        ? prisma.roadmapItem.findMany({
            where: dueWhere,
            orderBy: { nextReviewAt: "asc" },
            take: DUE_REVIEW_PREVIEW_LIMIT,
            select: {
              id: true,
              slug: true,
              title: true,
              nextReviewAt: true,
              roadmap: { select: { slug: true, title: true } },
            },
          })
        : Promise.resolve([]),
      canCount ? prisma.roadmapItem.count({ where: staleWhere }) : Promise.resolve(0),
    ]);

    const safeDueRows = Array.isArray(dueRowsRaw) ? dueRowsRaw : [];
    const dueReviewLessons: OwnerDueReviewLessonDto[] = safeDueRows
      .filter((row) => row.nextReviewAt != null && row.roadmap != null)
      .map((row) => ({
        id: row.id,
        slug: row.slug || row.id,
        title: row.title,
        roadmapSlug: row.roadmap.slug,
        roadmapTitle: row.roadmap.title,
        nextReviewAt: row.nextReviewAt!.toISOString(),
      }));

    return {
      dueReviewCount: dueCountRaw ?? 0,
      dueReviewLessons,
      staleLearningCount: staleCountRaw ?? 0,
    };
  } catch (error) {
    if (isMissingTableError(error, "RoadmapItem")) {
      return { dueReviewCount: 0, dueReviewLessons: [], staleLearningCount: 0 };
    }
    throw error;
  }
}

async function loadNewsQueueCounts(): Promise<{
  pendingNewsCount: number;
  stagedNewsCount: number;
}> {
  if (typeof prisma.newsItem?.count !== "function") {
    return { pendingNewsCount: 0, stagedNewsCount: 0 };
  }
  try {
    const [pendingRaw, stagedRaw] = await Promise.all([
      prisma.newsItem.count({
        where: {
          reviewStatus: { not: "dismissed" },
          isSaved: true,
          archivedAt: null,
          ingestStatus: "ready",
        },
      }),
      prisma.newsItem.count({
        where: {
          reviewStatus: { not: "dismissed" },
          isSaved: true,
          archivedAt: null,
          OR: [
            { summaryMeta: { contains: '"ideStage":' } },
            { summaryMeta: { contains: '"ideStage" :' } },
          ],
        },
      }),
    ]);

    return {
      pendingNewsCount: pendingRaw ?? 0,
      stagedNewsCount: stagedRaw ?? 0,
    };
  } catch (error) {
    if (isMissingTableError(error, "NewsItem")) {
      return { pendingNewsCount: 0, stagedNewsCount: 0 };
    }
    throw error;
  }
}

/**
 * Loads Owner-only action signals across Knowledge Hub, FSRS-lite reviews, and News queues.
 * Must NEVER be called or exposed to Visitors or `/p/<token>` Publication pages.
 */
export async function loadOwnerActionSignals(options?: {
  topicSlug?: string;
  limit?: number;
  includeEdges?: boolean;
  now?: Date;
}): Promise<OwnerActionSignalsDto> {
  const topicSlug = options?.topicSlug?.trim().toLowerCase() || undefined;
  const limit = options?.limit ?? 20;
  const includeEdges = options?.includeEdges === true;
  const now = options?.now ?? new Date();

  const [relations, reviews, news, prerequisiteEdges] = await Promise.all([
    loadRelationSignals(topicSlug, limit),
    loadReviewAndStaleSignals(topicSlug, now),
    loadNewsQueueCounts(),
    includeEdges ? loadPrerequisiteEdges(limit) : Promise.resolve(undefined),
  ]);

  return {
    contradicts: relations.contradicts,
    contradictsCount: relations.contradictsCount,
    prerequisiteIds: relations.prerequisiteIds,
    ...(includeEdges && prerequisiteEdges ? { prerequisiteEdges } : {}),
    pendingNewsCount: news.pendingNewsCount,
    stagedNewsCount: news.stagedNewsCount,
    dueReviewCount: reviews.dueReviewCount,
    dueReviewLessons: reviews.dueReviewLessons,
    staleLearningCount: reviews.staleLearningCount,
  };
}
