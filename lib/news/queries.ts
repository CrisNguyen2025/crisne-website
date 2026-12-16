import {
  assertVersion,
  expiringBy,
  writeTransitions,
  NewsConflict,
  type WriteOptions,
} from "./lifecycle";
import { deleteNewsRows } from "./purge";
import type { Prisma, NewsItem } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getNewsRawText } from "@/lib/r2-private";
import { buildNewsSearchText, normalizeTitleForCompare } from "./dedupe";
import { reingestNewsItem } from "./ingest";
import { notifyNewsWorker } from "./worker-trigger";
import {
  type BulkNewsActionType,
  type MarkReadRequest,
  type NewsCountsDto,
  type NewsFeedQueryParams,
  type NewsFeedResponseDto,
  type NewsFeedView,
  type NewsItemAnalysisDto,
  type NewsItemDto,
  type NewsLinkedLessonDto,
  type NewsTagCountDto,
  type UpdateNewsItemRequest,
  formatAnalysisRunLabel,
  mergeIdeStageIntoSummaryMeta,
  normalizeTagList,
  parseJsonStringArray,
  parseNewsSummaryMeta,
  serializeNewsItem,
  serializeNewsItemAnalysis,
} from "./schemas";

const MAX_SEARCH_SCANNED_ROWS = 5000;
const MAX_RETURNED_TAGS = 40;
const MAX_FEED_LIMIT = 300;
const MAX_ITEM_TAGS = 8;

function buildViewWhere(view?: NewsFeedView): Prisma.NewsItemWhereInput {
  switch (view) {
    case "inbox":
      return { reviewStatus: { not: "dismissed" }, isSaved: false };
    case "saved":
      return { reviewStatus: { not: "dismissed" }, isSaved: true, archivedAt: null };
    case "staged":
      return {
        reviewStatus: { not: "dismissed" },
        isSaved: true,
        archivedAt: null,
        OR: [
          { summaryMeta: { contains: '"ideStage":' } },
          { summaryMeta: { contains: '"ideStage" :' } },
        ],
      };
    case "savedArchived":
      return { reviewStatus: { not: "dismissed" }, isSaved: true, archivedAt: { not: null } };
    case "dismissed":
      return { reviewStatus: "dismissed" };
    case "done":
      return { OR: [{ isSaved: true }, { reviewStatus: "dismissed" }] };
    case "unread":
      return { reviewStatus: "published", readState: "unread" };
    case "all":
      return {};
    case "draft":
      return { reviewStatus: "draft" };
    case "queue":
      return {
        reviewStatus: { not: "dismissed" },
        ingestStatus: { in: ["queued", "processing", "failed"] },
      };
    default:
      return { reviewStatus: { not: "dismissed" } };
  }
}

async function resolveTopicSourceIds(topicSlug?: string): Promise<string[] | undefined> {
  const cleaned = topicSlug?.trim().toLowerCase() ?? "";
  if (!cleaned) return undefined;
  const rows = await prisma.newsSource.findMany({
    where: { defaultTopicSlug: cleaned },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

function addAgentConditions(
  state: NewsFeedQueryParams["agentState"],
  conditions: Prisma.NewsItemWhereInput[],
) {
  if (!state) return;
  conditions.push({ origin: "cron", reviewStatus: { not: "dismissed" } });
  if (state === "agent_processed") {
    conditions.push({ analyses: { some: { isActive: true, label: "Coding Agent" } } });
  } else {
    conditions.push({ ingestStatus: state === "failed" ? "failed" : "partial" });
  }
}

function buildFeedFilterWhere(
  params: Pick<
    NewsFeedQueryParams,
    | "agentState"
    | "shelf"
    | "archivedFrom"
    | "archivedTo"
    | "view"
    | "origin"
    | "tag"
    | "contentType"
    | "signalLevel"
    | "readState"
    | "sourceId"
    | "topicSlug"
    | "ingestStatus"
  >,
  options: { includeTags?: boolean; normalizedQuery?: string; topicSourceIds?: string[] } = {},
): Prisma.NewsItemWhereInput {
  const andConditions: Prisma.NewsItemWhereInput[] = [];
  addAgentConditions(params.agentState, andConditions);
  addShelfConditions(params, andConditions);
  if (options.topicSourceIds !== undefined) {
    andConditions.push({ sourceId: { in: options.topicSourceIds } });
  }
  if (params.signalLevel) {
    andConditions.push({
      OR: [
        { summaryMeta: { contains: `"signalLevel":"${params.signalLevel}"` } },
        { summaryMeta: { contains: `"signalLevel": "${params.signalLevel}"` } },
      ],
    });
  }
  if (options.includeTags !== false) {
    const tagFilter = params.tag?.trim().toLowerCase() ?? "";
    if (tagFilter) {
      andConditions.push({ tags: { contains: JSON.stringify(tagFilter) } });
    }
    if (params.contentType) {
      andConditions.push({ tags: { contains: JSON.stringify(params.contentType) } });
    }
  }
  if (options.normalizedQuery) {
    andConditions.push({
      OR: [{ searchText: { contains: options.normalizedQuery } }, { searchText: null }],
    });
  }

  return {
    ...buildViewWhere(params.view),
    ...(params.origin ? { origin: params.origin } : {}),
    ...(params.readState ? { readState: params.readState } : {}),
    ...(params.sourceId ? { sourceId: params.sourceId } : {}),
    ...(params.ingestStatus ? { ingestStatus: params.ingestStatus } : {}),
    ...(andConditions.length > 0 ? { AND: andConditions } : {}),
  };
}

function matchesSearchQuery(
  item: Pick<NewsItemDto, "title" | "tldr" | "domain" | "author" | "personalNote" | "tags">,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return true;
  const haystacks = [
    item.title,
    item.tldr ?? "",
    item.domain,
    item.author ?? "",
    item.personalNote ?? "",
    item.tags.join(" "),
  ];
  return haystacks.some((text) => normalizeTitleForCompare(text).includes(normalizedQuery));
}

const INGEST_STATUS_COUNT_KEYS = new Set<keyof NewsCountsDto>([
  "queued",
  "processing",
  "ready",
  "partial",
  "failed",
]);

function accumulateNewsCountGroup(
  counts: NewsCountsDto,
  row: {
    reviewStatus: string;
    ingestStatus: string;
    readState: string;
    isSaved: boolean;
    _count: { _all: number };
  },
): void {
  const n = row._count._all;
  const isDismissed = row.reviewStatus === "dismissed";
  counts.total += n;

  if (isDismissed) {
    counts.dismissed += n;
  } else {
    if (INGEST_STATUS_COUNT_KEYS.has(row.ingestStatus as keyof NewsCountsDto)) {
      counts[row.ingestStatus as "queued" | "processing" | "ready" | "partial" | "failed"] += n;
    }
    if (
      row.ingestStatus === "queued" ||
      row.ingestStatus === "processing" ||
      row.ingestStatus === "failed"
    ) {
      counts.queue += n;
    }
    if (row.isSaved) counts.saved += n;
    else counts.inbox += n;
  }

  if (row.reviewStatus === "draft") counts.draft += n;
  if (row.reviewStatus === "published" && row.readState === "unread") counts.unread += n;
  if (row.isSaved || isDismissed) counts.done += n;
}

export async function computeNewsCounts(): Promise<NewsCountsDto> {
  const [groups, archivedCount, stagedCount, blockedCount] = await Promise.all([
    prisma.newsItem.groupBy({
      by: ["reviewStatus", "ingestStatus", "readState", "isSaved"],
      _count: { _all: true },
    }),
    prisma.newsItem.count({
      where: { reviewStatus: { not: "dismissed" }, isSaved: true, archivedAt: { not: null } },
    }),
    prisma.newsItem.count({
      where: buildViewWhere("staged"),
    }),
    prisma.newsItem.count({
      where: {
        reviewStatus: { not: "dismissed" },
        ingestStatus: "partial",
        OR: [
          { extractionError: { contains: "[IP_BLOCKED]" } },
          { extractionError: { contains: "Your IP address is blocked" } },
        ],
      },
    }),
  ]);

  const counts: NewsCountsDto = {
    total: 0,
    queued: 0,
    processing: 0,
    ready: 0,
    partial: 0,
    blocked: blockedCount,
    failed: 0,
    draft: 0,
    unread: 0,
    saved: 0,
    staged: stagedCount,
    savedArchived: archivedCount,
    dismissed: 0,
    queue: 0,
    inbox: 0,
    done: 0,
  };

  for (const row of groups) {
    accumulateNewsCountGroup(counts, row);
  }
  counts.saved = Math.max(0, counts.saved - archivedCount);

  return counts;
}

async function computeTopicCounts(
  whereWithoutTopic: Prisma.NewsItemWhereInput,
): Promise<Record<string, number>> {
  const sourceDelegate = (prisma as typeof prisma & { newsSource?: typeof prisma.newsSource })
    .newsSource;
  if (!sourceDelegate?.findMany) return {};

  const sources = await sourceDelegate.findMany({
    where: { defaultTopicSlug: { not: null } },
    select: { id: true, defaultTopicSlug: true },
  });
  const slugBySourceId = new Map<string, string>();
  for (const src of sources) {
    const slug = src.defaultTopicSlug?.trim().toLowerCase();
    if (slug) slugBySourceId.set(src.id, slug);
  }
  if (slugBySourceId.size === 0) return {};

  const groups = await prisma.newsItem.groupBy({
    by: ["sourceId"],
    where: {
      AND: [whereWithoutTopic, { sourceId: { in: Array.from(slugBySourceId.keys()) } }],
    },
    _count: { _all: true },
  });

  const tally: Record<string, number> = {};
  for (const group of groups) {
    if (!group.sourceId) continue;
    const slug = slugBySourceId.get(group.sourceId);
    if (!slug) continue;
    tally[slug] = (tally[slug] ?? 0) + group._count._all;
  }
  return tally;
}

async function computeAvailableTags(where: Prisma.NewsItemWhereInput): Promise<NewsTagCountDto[]> {
  const rows = await prisma.newsItem.findMany({
    where,
    select: { tags: true },
  });

  const tally = new Map<string, number>();
  for (const row of rows) {
    try {
      const parsed: unknown = JSON.parse(row.tags);
      if (!Array.isArray(parsed)) continue;
      for (const raw of parsed) {
        if (typeof raw !== "string") continue;
        const clean = raw.trim().toLowerCase();
        if (!clean) continue;
        tally.set(clean, (tally.get(clean) ?? 0) + 1);
      }
    } catch {
      // Ignore malformed tag JSON
    }
  }

  return Array.from(tally.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, MAX_RETURNED_TAGS);
}

function appendQueryMatches(
  rows: Prisma.NewsItemGetPayload<object>[],
  normalizedQuery: string,
  limit: number,
  matches: NewsItemDto[],
): boolean {
  for (const row of rows) {
    const item = serializeNewsItem(row);
    if (!matchesSearchQuery(item, normalizedQuery)) continue;
    matches.push(item);
    if (matches.length >= limit) return true;
  }
  return false;
}

/**
 * Newest-first rows matching `where`. Without a text query this is one SQL page; with one, rows
 * are scanned in batches (search normalizes diacritics, which SQL cannot) until `limit` matches
 * are found or MAX_SEARCH_SCANNED_ROWS rows have been read.
 */
async function collectFeedItems(
  where: Prisma.NewsItemWhereInput,
  limit: number,
  normalizedQuery: string,
  orderBy: Prisma.NewsItemOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }],
  initialCursor?: string,
): Promise<NewsItemDto[]> {
  if (limit <= 0) return [];

  if (!normalizedQuery) {
    const rows = await prisma.newsItem.findMany({
      where,
      orderBy,
      take: limit,
      ...(initialCursor ? { cursor: { id: initialCursor }, skip: 1 } : {}),
    });
    return rows.map((row) => serializeNewsItem(row));
  }

  const matches: NewsItemDto[] = [];
  const rows = await prisma.newsItem.findMany({
    where,
    orderBy,
    take: MAX_SEARCH_SCANNED_ROWS,
    ...(initialCursor ? { cursor: { id: initialCursor }, skip: 1 } : {}),
  });
  appendQueryMatches(rows, normalizedQuery, limit, matches);
  return matches;
}

async function attachLinkedLessons(items: NewsItemDto[]): Promise<NewsItemDto[]> {
  const archivedIds = items.filter((item) => item.archivedAt !== null).map((item) => item.id);
  if (archivedIds.length === 0) return items;

  const provenanceRows = await prisma.knowledgeProvenance.findMany({
    where: { newsItemId: { in: archivedIds } },
    select: {
      newsItemId: true,
      lesson: {
        select: {
          id: true,
          slug: true,
          title: true,
          roadmap: { select: { slug: true } },
        },
      },
    },
  });

  const byItemId = new Map<string, NewsLinkedLessonDto[]>();
  const seenPairs = new Map<string, NewsLinkedLessonDto>();
  for (const row of provenanceRows) {
    if (!row.newsItemId) continue;
    const pairKey = `${row.newsItemId}\0${row.lesson.id}`;
    const previous = seenPairs.get(pairKey);
    if (previous) {
      previous.statementCount = (previous.statementCount ?? 1) + 1;
      continue;
    }
    const list = byItemId.get(row.newsItemId) ?? [];
    const linked = {
      statementCount: 1,
      lessonId: row.lesson.id,
      lessonSlug: row.lesson.slug,
      roadmapSlug: row.lesson.roadmap.slug,
      title: row.lesson.title,
    };
    list.push(linked);
    seenPairs.set(pairKey, linked);
    byItemId.set(row.newsItemId, list);
  }

  return items.map((item) =>
    item.archivedAt !== null ? { ...item, linkedLessons: byItemId.get(item.id) ?? [] } : item,
  );
}

async function attachPublicationTokens(items: NewsItemDto[]): Promise<NewsItemDto[]> {
  if (items.length === 0) return items;
  const rows = await prisma.publication.findMany({
    where: { newsItemId: { in: items.map((item) => item.id) } },
    select: { newsItemId: true, token: true },
  });
  const tokenByItemId = new Map(rows.map((row) => [row.newsItemId, row.token]));
  return items.map((item) => ({ ...item, publicationToken: tokenByItemId.get(item.id) ?? null }));
}

async function attachJobStages(items: NewsItemDto[]): Promise<NewsItemDto[]> {
  const activeIds = items
    .filter((item) => item.ingestStatus === "queued" || item.ingestStatus === "processing")
    .map((item) => item.id);
  if (activeIds.length === 0) return items;

  const jobs = await prisma.ingestJob.findMany({
    where: { newsItemId: { in: activeIds }, status: { in: ["pending", "running"] } },
    orderBy: { updatedAt: "desc" },
    select: { newsItemId: true, stage: true },
  });
  const stageByItemId = new Map<string, string | null>();
  for (const job of jobs) {
    if (!stageByItemId.has(job.newsItemId)) {
      stageByItemId.set(job.newsItemId, job.stage ?? null);
    }
  }
  return items.map((item) =>
    item.ingestStatus === "queued" || item.ingestStatus === "processing"
      ? { ...item, jobStage: stageByItemId.get(item.id) ?? null }
      : item,
  );
}

function buildSynthesizedFallbackAnalysis(item: NewsItemDto): NewsItemAnalysisDto | null {
  if (!item.tldr?.trim() && item.takeaways.length === 0) return null;
  const method = item.extractionMethod ?? "article";
  const preset = item.summaryMeta?.preset ?? null;
  const passType = preset && preset !== "balanced" ? "preset" : "default";
  return {
    id: `legacy:${item.id}`,
    newsItemId: item.id,
    passType,
    extractionMethod: method,
    preset,
    label: formatAnalysisRunLabel(passType, method, preset),
    title: item.title,
    tldr: item.tldr,
    takeaways: item.takeaways,
    summaryMeta: item.summaryMeta ?? null,
    isActive: true,
    createdAt: item.updatedAt,
  };
}

async function attachAnalyses(items: NewsItemDto[]): Promise<NewsItemDto[]> {
  if (items.length === 0) return items;
  const delegate = (prisma as typeof prisma & { newsItemAnalysis?: typeof prisma.newsItemAnalysis })
    .newsItemAnalysis;

  let rows: Awaited<ReturnType<typeof prisma.newsItemAnalysis.findMany>> = [];
  if (delegate) {
    try {
      rows = await delegate.findMany({
        where: { newsItemId: { in: items.map((item) => item.id) } },
        orderBy: { createdAt: "asc" },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/no such table:\s*["`]?NewsItemAnalysis/i.test(msg)) {
        throw err;
      }
    }
  }
  const byItemId = new Map<string, NewsItemAnalysisDto[]>();
  for (const row of rows) {
    const list = byItemId.get(row.newsItemId) ?? [];
    list.push(serializeNewsItemAnalysis(row));
    byItemId.set(row.newsItemId, list);
  }
  return items.map((item) => {
    const stored = byItemId.get(item.id);
    if (stored && stored.length > 0) {
      return { ...item, analyses: stored };
    }
    const fallback = item.ingestStatus === "ready" ? buildSynthesizedFallbackAnalysis(item) : null;
    return fallback ? { ...item, analyses: [fallback] } : item;
  });
}

function resolveFeedOrderBy(
  view: NewsFeedView | undefined,
  sortMode: NonNullable<NewsFeedQueryParams["sort"]>,
): Prisma.NewsItemOrderByWithRelationInput[] {
  if (view === "savedArchived") {
    return [{ pinned: "desc" }, { archivedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }];
  }
  if (sortMode === "published_desc") {
    return [{ publishedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }];
  }
  return [{ createdAt: "desc" }, { id: "desc" }];
}

export async function queryNewsFeed(
  params: NewsFeedQueryParams = {},
): Promise<NewsFeedResponseDto> {
  const safeLimit = Math.min(Math.max(1, params.limit ?? 50), MAX_FEED_LIMIT);
  const normalizedQuery = params.q ? normalizeTitleForCompare(params.q) : "";
  const sortMode = params.sort ?? "latest";
  const orderBy: Prisma.NewsItemOrderByWithRelationInput[] =
    params.view === "dismissed"
      ? [{ purgeAfter: "asc" }, { dismissedAt: "asc" }, { id: "asc" }]
      : resolveFeedOrderBy(params.view, sortMode);

  const topicSourceIds = await resolveTopicSourceIds(params.topicSlug);
  const where = buildFeedFilterWhere(params, {
    normalizedQuery: normalizedQuery || undefined,
    topicSourceIds,
  });
  const tagScopeWhere = buildFeedFilterWhere(params, {
    includeTags: false,
    topicSourceIds,
  });
  const topicCountScopeWhere = buildFeedFilterWhere(params, {
    normalizedQuery: normalizedQuery || undefined,
  });
  const probeLimit = safeLimit + 1;
  const cursor = params.cursor?.trim() || undefined;

  const loadItems = async (): Promise<NewsItemDto[]> => {
    if (
      params.view === "dismissed" ||
      params.view === "savedArchived" ||
      sortMode !== "curated_first" ||
      params.origin ||
      cursor
    ) {
      return collectFeedItems(where, probeLimit, normalizedQuery, orderBy, cursor);
    }
    // Curated (share/manual) items first, then cron items, each newest first
    const curated = await collectFeedItems(
      { ...where, origin: { not: "cron" } },
      probeLimit,
      normalizedQuery,
      orderBy,
    );
    const cron = await collectFeedItems(
      { ...where, origin: "cron" },
      probeLimit - curated.length,
      normalizedQuery,
      orderBy,
    );
    return [...curated, ...cron];
  };

  const [items, counts, tags, topicCounts] = await Promise.all([
    loadItems(),
    computeNewsCounts(),
    computeAvailableTags(tagScopeWhere),
    computeTopicCounts(topicCountScopeWhere),
  ]);

  const hasMore = items.length > safeLimit;
  const pageItems = items.slice(0, safeLimit);
  const nextCursor = hasMore ? (pageItems.at(-1)?.id ?? null) : null;
  const sliced = await attachAnalyses(
    await attachJobStages(await attachPublicationTokens(await attachLinkedLessons(pageItems))),
  );

  const duplicateIds = Array.from(
    new Set(
      sliced.map((item) => item.possibleDuplicateOfId).filter((id): id is string => Boolean(id)),
    ),
  );
  const duplicateTitles: Record<string, string> = {};
  if (duplicateIds.length > 0) {
    const related = await prisma.newsItem.findMany({
      where: { id: { in: duplicateIds } },
      select: { id: true, title: true },
    });
    for (const row of related) {
      duplicateTitles[row.id] = row.title;
    }
  }

  return {
    items: sliced,
    counts,
    tags,
    topicCounts,
    duplicateTitles,
    hasMore,
    nextCursor,
  };
}

export async function getNewsItemById(id: string): Promise<NewsItemDto | null> {
  const row = await prisma.newsItem.findUnique({ where: { id } });
  if (!row) return null;
  const [enriched] = await attachAnalyses([serializeNewsItem(row)]);
  return enriched;
}

export async function loadNewsItemRawText(
  id: string,
  maxChars = 12_000,
): Promise<{ rawText: string | null; rawTextTruncated: boolean; rawTextSource: "snapshot" | "feed" | null }> {
  const row = await prisma.newsItem.findUnique({
    where: { id },
    select: { extractedTextR2Key: true, feedFallbackText: true },
  });
  if (!row) return { rawText: null, rawTextTruncated: false, rawTextSource: null };

  let fullText: string | null = null;
  if (row.extractedTextR2Key) {
    try {
      fullText = await getNewsRawText(row.extractedTextR2Key);
    } catch (error) {
      console.warn("[news] R2 raw text read failed, falling back to feedFallbackText:", error);
    }
  }
  const rawTextSource = fullText ? "snapshot" : "feed";
  if (!fullText && row.feedFallbackText?.trim()) {
    fullText = row.feedFallbackText.trim();
  }
  if (!fullText) return { rawText: null, rawTextTruncated: false, rawTextSource: null };

  const safeLimit = Math.min(24_000, Math.max(500, maxChars));
  if (fullText.length <= safeLimit) {
    return { rawText: fullText, rawTextTruncated: false, rawTextSource };
  }
  return {
    rawText: `${fullText.slice(0, safeLimit).trimEnd()}…`,
    rawTextTruncated: true,
    rawTextSource,
  };
}

export async function activateNewsItemAnalysis(
  newsItemId: string,
  analysisId: string,
): Promise<NewsItemDto | null> {
  const target = await prisma.newsItemAnalysis.findFirst({
    where: { id: analysisId, newsItemId },
  });
  if (!target) return null;

  const existing = await prisma.newsItem.findUnique({
    where: { id: newsItemId },
    select: {
      id: true,
      domain: true,
      author: true,
      personalNote: true,
      tags: true,
      summaryMeta: true,
      updatedAt: true,
    },
  });
  if (!existing) return null;

  const targetMeta = parseNewsSummaryMeta(target.summaryMeta);
  const nextTags = parseJsonStringArray(existing.tags);
  const nextSearchText = buildNewsSearchText({
    title: target.title,
    tldr: target.tldr,
    whyItMatters: targetMeta?.whyItMatters,
    caveats: targetMeta?.caveats,
    domain: existing.domain,
    author: existing.author,
    personalNote: existing.personalNote,
    tags: nextTags,
  });

  await prisma.$transaction([
    prisma.newsItemAnalysis.updateMany({
      where: { newsItemId, isActive: true },
      data: { isActive: false },
    }),
    prisma.newsItemAnalysis.update({
      where: { id: target.id },
      data: { isActive: true },
    }),
    prisma.newsItem.update({
      where: { id: newsItemId, updatedAt: existing.updatedAt },
      data: {
        title: target.title,
        normalizedTitle: normalizeTitleForCompare(target.title),
        tldr: target.tldr,
        takeaways: target.takeaways,
        summaryMeta: mergeIdeStageIntoSummaryMeta(target.summaryMeta, parseNewsSummaryMeta(existing.summaryMeta)?.ideStage ?? null),
        extractionMethod: target.extractionMethod,
        searchText: nextSearchText,
      },
    }),
  ]);

  return getNewsItemById(newsItemId);
}

interface ExistingNewsLifecycle {
  reviewStatus: string;
  dismissedAt: Date | null;
  archivedAt: Date | null;
}

function normalizeNullableText(value: string | null): string | null {
  const trimmed = value === null ? "" : value.trim();
  return trimmed ? trimmed : null;
}

function applySavedAndArchiveUpdate(
  data: Prisma.NewsItemUpdateInput,
  existing: ExistingNewsLifecycle,
  input: UpdateNewsItemRequest,
): void {
  if (input.isSaved !== undefined) {
    data.isSaved = input.isSaved;
    if (!input.isSaved) {
      data.archivedAt = null;
    }
  }
  if (input.isArchived === undefined) return;
  if (input.isArchived) {
    data.archivedAt = existing.archivedAt ?? new Date();
    data.isSaved = true;
    return;
  }
  data.archivedAt = null;
}

function applyReviewStatusUpdate(
  data: Prisma.NewsItemUpdateInput,
  existing: ExistingNewsLifecycle,
  reviewStatus: UpdateNewsItemRequest["reviewStatus"],
): void {
  if (reviewStatus === undefined) return;
  data.reviewStatus = reviewStatus;
  if (reviewStatus !== "dismissed") {
    data.dismissedAt = null;
    return;
  }
  const keepDismissedAt = existing.reviewStatus === "dismissed" && existing.dismissedAt;
  data.dismissedAt = keepDismissedAt ? existing.dismissedAt : new Date();
  data.archivedAt = null;
}

function applyIdeStageUpdate(
  data: Prisma.NewsItemUpdateInput,
  rawSummaryMeta: string | null,
  input: UpdateNewsItemRequest,
): void {
  const shouldClearOnLifecycle =
    input.isArchived === true || input.isSaved === false || input.reviewStatus === "dismissed";
  if (shouldClearOnLifecycle || input.ideStage === null) {
    const clearedMeta = mergeIdeStageIntoSummaryMeta(rawSummaryMeta, null);
    if (clearedMeta !== rawSummaryMeta) {
      data.summaryMeta = clearedMeta;
    }
    return;
  }
  if (input.ideStage === undefined) return;
  data.isSaved = true;
  data.archivedAt = null;
  data.reviewStatus = "published";
  data.dismissedAt = null;
  data.summaryMeta = mergeIdeStageIntoSummaryMeta(rawSummaryMeta, {
    ...input.ideStage,
    stagedAt: input.ideStage.stagedAt ?? new Date().toISOString(),
  });
}

export async function updateNewsItem(
  id: string,
  input: UpdateNewsItemRequest,
  options: WriteOptions = {},
): Promise<NewsItemDto | null> {
  return prisma.$transaction((tx) => patchInTransaction(tx, id, input, options));
}

async function patchInTransaction(
  tx: Prisma.TransactionClient,
  id: string,
  input: UpdateNewsItemRequest,
  options: WriteOptions,
) {
  const existing = await tx.newsItem.findUnique({ where: { id } });
  if (!existing) return null;

  const data = lifecycleData(existing, input);
  if (input.readState !== undefined) {
    data.readState = input.readState;
  }
  if (input.compactSummary !== undefined) {
    data.compactSummary = normalizeNullableText(input.compactSummary);
  }

  applyContentUpdate(data, existing, input);
  if (isTransition(input)) {
    const [updated] = await writeTransitions(tx, [existing], input, () => data, options);
    return serializeNewsItem(updated ?? existing);
  }
  assertVersion(existing, options);
  if (existing.reviewStatus === "dismissed" && !existing.dismissedAt)
    data.dismissedAt = existing.updatedAt;
  if (input.compactSummary !== undefined) data.triageVersion = { increment: 1 };
  return serializeNewsItem(await tx.newsItem.update({ where: { id }, data }));
}

export async function deleteNewsItem(id: string): Promise<boolean> {
  return (await deleteNewsRows([{ id }])).purgedCount === 1;
}

export async function moveNews(ids: string[], patch: UpdateNewsItemRequest, options: WriteOptions) {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.newsItem.findMany({ where: { id: { in: ids } } });
      if (options.versions && rows.length !== new Set(ids).size)
        throw new NewsConflict("Danh sách đã thay đổi.");
      const updated = await writeTransitions(
        tx,
        rows,
        patch,
        (row) => {
          // Unarchiving a saved draft must not publish it.
          if (row.archivedAt && patch.isArchived === false && patch.isSaved)
            return lifecycleData(row, { isArchived: false });
          return lifecycleData(row, patch);
        },
        options,
      );
      return { affectedCount: updated.length };
    },
    { timeout: 15000 },
  );
}

export async function markNewsItemsAsRead(params: MarkReadRequest = {}): Promise<number> {
  const topicSourceIds = await resolveTopicSourceIds(params.topicSlug);
  const result = await prisma.newsItem.updateMany({
    where: {
      ...buildFeedFilterWhere(params, { topicSourceIds }),
      readState: "unread",
    },
    data: { readState: "read" },
  });
  return result.count;
}

export async function runBulkNewsAction(
  ids: string[],
  action: BulkNewsActionType,
  options: WriteOptions = {},
): Promise<{ affectedCount: number }> {
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length === 0) return { affectedCount: 0 };

  if (action === "save")
    return moveNews(uniqueIds, { isSaved: true, reviewStatus: "published" }, options);
  if (action === "dismiss")
    return moveNews(uniqueIds, { isSaved: false, reviewStatus: "dismissed" }, options);
  if (action === "mark_read") {
    const res = await prisma.newsItem.updateMany({
      where: { id: { in: uniqueIds }, readState: "unread" },
      data: { readState: "read" },
    });
    return { affectedCount: res.count };
  }
  if (action === "delete")
    return { affectedCount: (await deleteNewsRows(uniqueIds.map((id) => ({ id })))).purgedCount };
  if (action === "stage_ide") {
    const rows = await prisma.newsItem.findMany({
      where: { id: { in: uniqueIds }, reviewStatus: { not: "dismissed" } },
      select: { id: true, summaryMeta: true, triageVersion: true },
    });
    if (rows.length === 0) return { affectedCount: 0 };
    const stagedAt = new Date().toISOString();
    await prisma.$transaction(
      rows.map((row) => {
        const existingMeta = parseNewsSummaryMeta(row.summaryMeta);
        return prisma.newsItem.update({
          where: { id: row.id, triageVersion: row.triageVersion },
          data: {
            isSaved: true,
            archivedAt: null,
            pinned: false,
            remindAt: null,
            triageVersion: { increment: 1 },
            reviewStatus: "published",
            dismissedAt: null,
            summaryMeta: mergeIdeStageIntoSummaryMeta(row.summaryMeta, {
              ...(existingMeta?.ideStage ?? {}),
              stagedAt,
            }),
          },
        });
      }),
    );
    return { affectedCount: rows.length };
  }
  if (action === "unstage_ide") {
    const rows = await prisma.newsItem.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, summaryMeta: true, triageVersion: true },
    });
    const toUpdate = rows.filter((row) => Boolean(parseNewsSummaryMeta(row.summaryMeta)?.ideStage));
    if (toUpdate.length === 0) return { affectedCount: 0 };
    await prisma.$transaction(
      toUpdate.map((row) =>
        prisma.newsItem.update({
          where: { id: row.id, triageVersion: row.triageVersion },
          data: {
            triageVersion: { increment: 1 },
            summaryMeta: mergeIdeStageIntoSummaryMeta(row.summaryMeta, null),
          },
        }),
      ),
    );
    return { affectedCount: toUpdate.length };
  }

  let affectedCount = 0;
  for (const id of uniqueIds) {
    const res = await reingestNewsItem(id, false, { skipWake: true });
    if (res) affectedCount += 1;
  }
  if (affectedCount > 0) {
    notifyNewsWorker();
  }
  return { affectedCount };
}

export async function previewDismissed(params: NewsFeedQueryParams, ids?: string[]) {
  const normalizedQuery = normalizeTitleForCompare(params.q ?? "");
  const where = buildFeedFilterWhere(
    { ...params, view: "dismissed" },
    {
      normalizedQuery,
      topicSourceIds: await resolveTopicSourceIds(params.topicSlug),
    },
  );
  const rows = await prisma.newsItem.findMany({
    where: { ...where, ...(ids ? { id: { in: ids } } : {}) },
    select: {
      id: true,
      updatedAt: true,
      triageVersion: true,
      publication: { select: { id: true } },
      _count: { select: { provenances: true } },
      title: true,
      tldr: true,
      domain: true,
      author: true,
      personalNote: true,
      tags: true,
    },
  });
  return rows
    .filter(
      (row) =>
        !normalizedQuery ||
        matchesSearchQuery(
          {
            ...row,
            tags: parseJsonStringArray(row.tags),
          },
          normalizedQuery,
        ),
    )
    .map((row) => ({
      id: row.id,
      updatedAt: row.updatedAt.toISOString(),
      version: row.triageVersion,
      published: Boolean(row.publication),
      references: row._count.provenances,
    }));
}

function addShelfConditions(
  params: NewsFeedQueryParams,
  andConditions: Prisma.NewsItemWhereInput[],
) {
  if (params.view === "savedArchived") {
    if (params.shelf === "linked") andConditions.push({ provenances: { some: {} } });
    if (params.shelf === "unlinked") andConditions.push({ provenances: { none: {} } });
    if (params.shelf === "due") andConditions.push({ remindAt: { lte: new Date() } });
    if (params.shelf === "pinned") andConditions.push({ pinned: true });
    if (params.archivedFrom)
      andConditions.push({ archivedAt: { gte: new Date(params.archivedFrom) } });
    if (params.archivedTo) andConditions.push({ archivedAt: { lt: new Date(params.archivedTo) } });
  }
  if (params.view === "dismissed" && params.shelf === "expiring")
    andConditions.push(expiringBy(new Date(Date.now() + 72 * 3600000)));
}

function isTransition(input: UpdateNewsItemRequest) {
  return (
    input.isSaved !== undefined ||
    input.isArchived !== undefined ||
    input.reviewStatus !== undefined ||
    input.ideStage !== undefined
  );
}

function lifecycleData(existing: NewsItem, input: UpdateNewsItemRequest) {
  const data: Prisma.NewsItemUpdateInput = {};
  applySavedAndArchiveUpdate(data, existing, input);
  applyReviewStatusUpdate(data, existing, input.reviewStatus);
  applyIdeStageUpdate(data, existing.summaryMeta, input);
  return data;
}
function applyContentUpdate(data: Prisma.NewsItemUpdateInput, existing: NewsItem, input: UpdateNewsItemRequest) {
  const nextTags =
    input.tags !== undefined
      ? normalizeTagList(input.tags, MAX_ITEM_TAGS)
      : parseJsonStringArray(existing.tags);
  if (input.tags !== undefined) {
    data.tags = JSON.stringify(nextTags);
  }
  const nextNote =
    input.personalNote !== undefined
      ? normalizeNullableText(input.personalNote)
      : existing.personalNote;
  if (input.personalNote !== undefined) {
    data.personalNote = nextNote;
  }
  const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
  if (input.title !== undefined) {
    data.title = nextTitle;
    data.normalizedTitle = normalizeTitleForCompare(nextTitle);
  }
  const nextTldr = input.tldr !== undefined ? normalizeNullableText(input.tldr) : existing.tldr;
  if (input.tldr !== undefined) {
    data.tldr = nextTldr;
  }
  if (input.takeaways !== undefined) {
    data.takeaways = JSON.stringify(input.takeaways.map((point) => point.trim()).filter(Boolean));
  }

  if (
    [input.title, input.tldr, input.tags, input.personalNote, input.takeaways].some(
      (value) => value !== undefined,
    )
  ) {
    const existingMeta = parseNewsSummaryMeta(existing.summaryMeta);
    data.searchText = buildNewsSearchText({
      title: nextTitle,
      tldr: nextTldr,
      whyItMatters: existingMeta?.whyItMatters,
      caveats: existingMeta?.caveats,
      domain: existing.domain,
      author: existing.author,
      personalNote: nextNote,
      tags: nextTags,
    });
  }
}
