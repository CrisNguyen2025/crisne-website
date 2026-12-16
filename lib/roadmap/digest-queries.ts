import { attachPractice } from "./practice.server";
import { prisma } from "@/lib/prisma";
import { isMissingTableError } from "@/lib/provenance/relations";
import { extractDigestFacets, type DigestFacetSource } from "./digest-content";
import { isDigestFacet, resolveReviewFacet } from "./digest-facets";
import {
  classifyAndSortDigestKnown,
  parseUtcMs,
  selectDigestLearningItems,
} from "./digest-order";
import {
  DIGEST_MAX_EXCLUDE_IDS,
  DIGEST_REVIEW_FETCH_LIMIT,
  type DigestLearningItem,
  type DigestOverview,
  type DigestReconcileSkipped,
  type DigestReviewBucket,
  type DigestReviewItem,
  type DigestSchedule,
  type DigestTargetSuggestion,
  type DigestTopicOption,
  type DigestUpcomingItem,
} from "./digest-types";
import {
  buildDueReviewWhere,
  buildUnscheduledKnownWhere,
  buildUpcomingReviewWhere,
} from "./owner-signals";

const REVIEW_ITEM_SELECT = {
  id: true,
  slug: true,
  title: true,
  section: true,
  status: true,
  content: true,
  reviewIntervalDays: true,
  easeScore: true,
  nextReviewAt: true,
  statusUpdatedAt: true,
  reviewFacet: true,
  roadmap: { select: { slug: true, title: true } },
} as const;

const POPULATED_CONTENT_FILTER = {
  AND: [{ content: { not: null } }, { content: { not: "" } }],
};

interface RawReviewRow {
  id: string;
  slug: string;
  title: string;
  section: string | null;
  status: string;
  content: string | null;
  reviewIntervalDays: number | null;
  easeScore: number | null;
  nextReviewAt: Date | null;
  statusUpdatedAt: Date | null;
  reviewFacet: string | null;
  roadmap: { slug: string; title: string } | null;
}

export function toDigestSchedule(
  row: Pick<
    RawReviewRow,
    | "reviewIntervalDays"
    | "easeScore"
    | "nextReviewAt"
    | "statusUpdatedAt"
    | "reviewFacet"
  >
): DigestSchedule {
  return {
    reviewIntervalDays: row.reviewIntervalDays,
    easeScore: row.easeScore,
    nextReviewAt: row.nextReviewAt?.toISOString() ?? null,
    statusUpdatedAt: row.statusUpdatedAt?.toISOString() ?? null,
    reviewFacet: row.reviewFacet,
  };
}

type FacetsById = Map<string, DigestFacetSource[]>;

function mapReviewItem(
  row: RawReviewRow,
  bucket: DigestReviewBucket,
  facetsById: FacetsById,
  pinnedFacet?: string | null
): DigestReviewItem | null {
  if (!row.roadmap) return null;
  const facets = extractDigestFacets(row.content, row.title);
  facetsById.set(row.id, facets);
  const facet = resolveReviewFacet(
    facets.map((f) => f.prompt.facet).filter(isDigestFacet),
    pinnedFacet ?? row.reviewFacet
  );
  return {
    id: row.id,
    slug: row.slug || row.id,
    title: row.title,
    section: row.section ?? null,
    roadmapSlug: row.roadmap.slug,
    roadmapTitle: row.roadmap.title,
    bucket,
    schedule: toDigestSchedule(row),
    prompt: facets.find((f) => f.prompt.facet === facet)?.prompt ?? null,
  };
}

function dedupeRows(rows: RawReviewRow[]): RawReviewRow[] {
  const seen = new Set<string>();
  const unique: RawReviewRow[] = [];
  for (const row of rows) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    unique.push(row);
  }
  return unique;
}

async function loadBlockedTargetIds(targetIds: string[]): Promise<Set<string>> {
  const blocked = new Set<string>();
  if (
    typeof prisma.knowledgeRelation?.findMany !== "function" ||
    targetIds.length === 0
  ) {
    return blocked;
  }
  try {
    const edges = await prisma.knowledgeRelation.findMany({
      where: {
        relationType: "prerequisite",
        status: { not: "dismissed" },
        toLessonId: { in: targetIds },
      },
      select: {
        toLessonId: true,
        fromLesson: { select: { status: true } },
      },
    });
    for (const edge of Array.isArray(edges) ? edges : []) {
      const prereqStatus =
        edge.fromLesson?.status?.trim().toLowerCase() || "known";
      if (prereqStatus !== "known") {
        blocked.add(edge.toLessonId);
      }
    }
  } catch (error) {
    if (!isMissingTableError(error, "KnowledgeRelation")) {
      throw error;
    }
  }
  return blocked;
}

async function pickSuggestedTarget(
  scopedSlug: string | undefined
): Promise<DigestTargetSuggestion | null> {
  const targetRows = await prisma.roadmapItem.findMany({
    where: {
      status: "target",
      ...(scopedSlug ? { roadmap: { slug: scopedSlug } } : {}),
    },
    orderBy: [{ roadmap: { order: "asc" } }, { order: "asc" }, { id: "asc" }],
    take: DIGEST_REVIEW_FETCH_LIMIT,
    select: {
      id: true,
      slug: true,
      title: true,
      roadmap: { select: { slug: true, title: true } },
    },
  });

  const safeTargets = Array.isArray(targetRows)
    ? targetRows.filter((row) => row.roadmap != null)
    : [];
  if (safeTargets.length === 0) return null;

  const blockedTargetIds = await loadBlockedTargetIds(
    safeTargets.map((row) => row.id)
  );
  const eligible = safeTargets.find((row) => !blockedTargetIds.has(row.id));
  if (!eligible || !eligible.roadmap) return null;
  return {
    id: eligible.id,
    slug: eligible.slug || eligible.id,
    title: eligible.title,
    roadmapSlug: eligible.roadmap.slug,
    roadmapTitle: eligible.roadmap.title,
  };
}

export async function loadDigestOverview(options?: {
  excludeIds?: string[];
  topicSlug?: string;
  now?: Date;
}): Promise<DigestOverview> {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();
  const requestedSlug = options?.topicSlug?.trim().toLowerCase() || "";

  const topicRows = await prisma.roadmap.findMany({
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    select: { id: true, slug: true, title: true },
  });
  const topics: DigestTopicOption[] = (
    Array.isArray(topicRows) ? topicRows : []
  ).map((t) => ({
    id: t.id,
    slug: t.slug,
    title: t.title,
  }));

  const activeTopic = requestedSlug
    ? (topics.find((t) => t.slug.toLowerCase() === requestedSlug) ?? null)
    : null;

  if (requestedSlug && !activeTopic) {
    return {
      kind: "invalid_topic",
      requestedTopicSlug: requestedSlug,
      topics,
      nowIso,
    };
  }

  const scopedSlug = activeTopic?.slug;
  const dueWhere = buildDueReviewWhere(scopedSlug, now);
  const pageFilter = buildExcludePageFilter(options?.excludeIds);
  const unscheduledWhere = buildUnscheduledKnownWhere(scopedSlug);
  const upcomingWhere = buildUpcomingReviewWhere(scopedSlug, now);
  const scopeWhere = scopedSlug ? { roadmap: { slug: scopedSlug } } : {};

  const [
    dueCountRaw,
    unscheduledCountRaw,
    totalLessonsRaw,
    dueRowsRaw,
    unscheduledNullRowsRaw,
    unscheduledDatedRowsRaw,
    nextUpcomingRow,
    learningRowsRaw,
    knownIntervals,
  ] = await Promise.all([
    prisma.roadmapItem.count({ where: dueWhere }),
    prisma.roadmapItem.count({ where: unscheduledWhere }),
    prisma.roadmapItem.count({ where: scopeWhere }),
    prisma.roadmapItem.findMany({
      where: { ...dueWhere, ...pageFilter, ...POPULATED_CONTENT_FILTER },
      orderBy: [{ nextReviewAt: "asc" }, { id: "asc" }],
      take: DIGEST_REVIEW_FETCH_LIMIT + 1,
      select: REVIEW_ITEM_SELECT,
    }),
    prisma.roadmapItem.findMany({
      where: {
        ...unscheduledWhere,
        ...pageFilter,
        ...POPULATED_CONTENT_FILTER,
        statusUpdatedAt: null,
      },
      orderBy: [{ id: "asc" }],
      take: DIGEST_REVIEW_FETCH_LIMIT + 1,
      select: REVIEW_ITEM_SELECT,
    }),
    prisma.roadmapItem.findMany({
      where: {
        ...unscheduledWhere,
        ...pageFilter,
        ...POPULATED_CONTENT_FILTER,
        statusUpdatedAt: { not: null },
      },
      orderBy: [{ statusUpdatedAt: "asc" }, { id: "asc" }],
      take: DIGEST_REVIEW_FETCH_LIMIT + 1,
      select: REVIEW_ITEM_SELECT,
    }),
    prisma.roadmapItem.findFirst({
      where: upcomingWhere,
      orderBy: [{ nextReviewAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        slug: true,
        title: true,
        nextReviewAt: true,
        roadmap: { select: { slug: true, title: true } },
      },
    }),
    prisma.roadmapItem.findMany({
      where: { status: "learning", ...scopeWhere },
      orderBy: [
        { statusUpdatedAt: "asc" },
        { updatedAt: "asc" },
        { id: "asc" },
      ],
      take: DIGEST_REVIEW_FETCH_LIMIT,
      select: {
        id: true,
        slug: true,
        title: true,
        status: true,
        statusUpdatedAt: true,
        updatedAt: true,
        roadmap: { select: { slug: true, title: true } },
      },
    }),
    prisma.roadmapItem.findMany({
      where: { status: "known", ...scopeWhere },
      select: { id: true, reviewIntervalDays: true },
    }),
  ]);

  const combinedRows = dedupeRows([
    ...(Array.isArray(dueRowsRaw) ? (dueRowsRaw as RawReviewRow[]) : []),
    ...(Array.isArray(unscheduledNullRowsRaw)
      ? (unscheduledNullRowsRaw as RawReviewRow[])
      : []),
    ...(Array.isArray(unscheduledDatedRowsRaw)
      ? (unscheduledDatedRowsRaw as RawReviewRow[])
      : []),
  ]);
  const sortedKnown = classifyAndSortDigestKnown(combinedRows, now);
  const dueIds = new Set(sortedKnown.due.map((row) => row.id));
  const facetsById: FacetsById = new Map();
  const reviewItems = sortedKnown.reviewable
    .slice(0, DIGEST_REVIEW_FETCH_LIMIT)
    .map((row) =>
      mapReviewItem(row, dueIds.has(row.id) ? "due" : "unscheduled", facetsById)
    )
    .filter((item): item is DigestReviewItem => item !== null);

  await attachPractice(
    reviewItems,
    new Map(combinedRows.map((r) => [r.id, r])),
    facetsById,
    now
  );
  const nextUpcoming: DigestUpcomingItem | null =
    nextUpcomingRow && nextUpcomingRow.nextReviewAt && nextUpcomingRow.roadmap
      ? {
          id: nextUpcomingRow.id,
          slug: nextUpcomingRow.slug || nextUpcomingRow.id,
          title: nextUpcomingRow.title,
          roadmapSlug: nextUpcomingRow.roadmap.slug,
          roadmapTitle: nextUpcomingRow.roadmap.title,
          nextReviewAt: nextUpcomingRow.nextReviewAt.toISOString(),
        }
      : null;

  const safeLearningRows = Array.isArray(learningRowsRaw)
    ? learningRowsRaw.filter((row) => row.roadmap != null)
    : [];
  const learningItems: DigestLearningItem[] = selectDigestLearningItems(
    safeLearningRows,
    now,
    2
  ).map(({ item, activeSinceMs, isStale }) => ({
    id: item.id,
    slug: item.slug || item.id,
    title: item.title,
    roadmapSlug: item.roadmap!.slug,
    roadmapTitle: item.roadmap!.title,
    activeSince: new Date(activeSinceMs).toISOString(),
    isStale,
  }));

  const suggestedTarget =
    learningItems.length === 0 ? await pickSuggestedTarget(scopedSlug) : null;

  const dueCount = dueCountRaw ?? 0;
  const unscheduledCount = unscheduledCountRaw ?? 0;

  return {
    kind: "ready",
    topics,
    activeTopic,
    nowIso,
    dueCount,
    unscheduledCount,
    reviewableTotal: dueCount + unscheduledCount,
    totalLessonsInScope: totalLessonsRaw ?? 0,
    reviewItems,
    knownIntervals,
    hasMoreCandidates:
      sortedKnown.reviewable.length > DIGEST_REVIEW_FETCH_LIMIT,
    nextUpcoming,
    learningItems,
    suggestedTarget,
  };
}

function collectUniqueIds(rawIds: string[], limit: number): string[] {
  const uniqueIds: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawIds) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    uniqueIds.push(id);
    if (uniqueIds.length >= limit) break;
  }
  return uniqueIds;
}

function buildExcludePageFilter(rawIds?: string[]): {
  id?: { notIn: string[] };
} {
  if (!rawIds || rawIds.length === 0) return {};
  const excludedIds = collectUniqueIds(rawIds, DIGEST_MAX_EXCLUDE_IDS);
  return excludedIds.length > 0 ? { id: { notIn: excludedIds } } : {};
}

function classifyReconcileRow(
  row: RawReviewRow | undefined,
  normalizedTopic: string,
  startedAtMs: number | null,
  now: Date,
  session: { isRecorded: boolean; facet?: string | null },
  facetsById: FacetsById
): {
  item: DigestReviewItem | null;
  skipReason: keyof DigestReconcileSkipped | null;
} {
  if (!row || !row.roadmap) {
    return { item: null, skipReason: "deleted" };
  }
  if (normalizedTopic && row.roadmap.slug.toLowerCase() !== normalizedTopic) {
    return { item: null, skipReason: "movedOrInvalid" };
  }

  const status = row.status?.trim().toLowerCase() || "known";
  const isFutureScheduled = row.nextReviewAt !== null && row.nextReviewAt > now;
  const updatedAfterStart =
    startedAtMs !== null &&
    row.statusUpdatedAt !== null &&
    row.statusUpdatedAt.getTime() > startedAtMs;

  // Bài chính phiên này vừa ghi lịch thì vẫn thuộc phiên
  const isReviewedElsewhere =
    !session.isRecorded && (isFutureScheduled || updatedAfterStart);
  if (status !== "known" || isReviewedElsewhere) {
    return { item: null, skipReason: "reviewed" };
  }

  const bucket: DigestReviewBucket =
    row.nextReviewAt === null ? "unscheduled" : "due";
  const mapped = mapReviewItem(row, bucket, facetsById, session.facet);
  if (!mapped || !mapped.prompt) {
    return { item: null, skipReason: "noPrompt" };
  }
  return { item: mapped, skipReason: null };
}

export async function reconcileDigestLessons(options: {
  ids: string[];
  topicSlug?: string;
  pins?: Record<string, string>;
  facets?: Record<string, string | null>;
  recordedIds?: string[];
  startedAt?: string;
  now?: Date;
}): Promise<{ items: DigestReviewItem[]; skipped: DigestReconcileSkipped }> {
  const now = options.now ?? new Date();
  const normalizedTopic = options.topicSlug?.trim().toLowerCase() || "";
  const startedAtMs = parseUtcMs(options.startedAt);
  const skipped: DigestReconcileSkipped = {
    deleted: 0,
    reviewed: 0,
    movedOrInvalid: 0,
    noPrompt: 0,
  };

  const uniqueIds = collectUniqueIds(options.ids, DIGEST_REVIEW_FETCH_LIMIT);
  if (uniqueIds.length === 0) {
    return { items: [], skipped };
  }

  const rows = (await prisma.roadmapItem.findMany({
    where: { id: { in: uniqueIds } },
    select: REVIEW_ITEM_SELECT,
  })) as RawReviewRow[];

  const byId = new Map(
    (Array.isArray(rows) ? rows : []).map((row) => [row.id, row])
  );
  const items: DigestReviewItem[] = [];
  const facetsById: FacetsById = new Map();
  const recorded = new Set(options.recordedIds);

  for (const id of uniqueIds) {
    const result = classifyReconcileRow(
      byId.get(id),
      normalizedTopic,
      startedAtMs,
      now,
      { isRecorded: recorded.has(id), facet: options.facets?.[id] },
      facetsById
    );
    if (result.skipReason) {
      skipped[result.skipReason] += 1;
    } else if (result.item) {
      items.push(result.item);
    }
  }

  await attachPractice(items, byId, facetsById, now, options.pins);
  return { items, skipped };
}
