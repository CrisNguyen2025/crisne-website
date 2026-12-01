import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeTitleForCompare } from "./dedupe";
import {
  type MarkReadRequest,
  type NewsCountsDto,
  type NewsFeedQueryParams,
  type NewsFeedResponseDto,
  type NewsFeedView,
  type NewsItemDto,
  type NewsLinkedLessonDto,
  type NewsTagCountDto,
  type UpdateNewsItemRequest,
  normalizeTagList,
  serializeNewsItem,
} from "./schemas";

const SEARCH_BATCH_SIZE = 500;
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

function buildFeedFilterWhere(
  params: Pick<NewsFeedQueryParams, "view" | "origin" | "tag" | "contentType" | "readState">,
  options: { includeTags?: boolean } = {}
): Prisma.NewsItemWhereInput {
  const andConditions: Prisma.NewsItemWhereInput[] = [];
  if (options.includeTags !== false) {
    const tagFilter = params.tag?.trim().toLowerCase() ?? "";
    if (tagFilter) {
      andConditions.push({ tags: { contains: JSON.stringify(tagFilter) } });
    }
    if (params.contentType) {
      andConditions.push({ tags: { contains: JSON.stringify(params.contentType) } });
    }
  }

  return {
    ...buildViewWhere(params.view),
    ...(params.origin ? { origin: params.origin } : {}),
    ...(params.readState ? { readState: params.readState } : {}),
    ...(andConditions.length > 0 ? { AND: andConditions } : {}),
  };
}

function matchesSearchQuery(item: NewsItemDto, normalizedQuery: string): boolean {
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
  row: { reviewStatus: string; ingestStatus: string; readState: string; isSaved: boolean; _count: { _all: number } }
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
    if (row.ingestStatus === "queued" || row.ingestStatus === "processing" || row.ingestStatus === "failed") {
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
  const [groups, archivedCount] = await Promise.all([
    prisma.newsItem.groupBy({
      by: ["reviewStatus", "ingestStatus", "readState", "isSaved"],
      _count: { _all: true },
    }),
    prisma.newsItem.count({
      where: { reviewStatus: { not: "dismissed" }, isSaved: true, archivedAt: { not: null } },
    }),
  ]);

  const counts: NewsCountsDto = {
    total: 0,
    queued: 0,
    processing: 0,
    ready: 0,
    partial: 0,
    failed: 0,
    draft: 0,
    unread: 0,
    saved: 0,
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
  matches: NewsItemDto[]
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
  orderBy: Prisma.NewsItemOrderByWithRelationInput[] = [
    { createdAt: "desc" },
    { id: "desc" },
  ]
): Promise<NewsItemDto[]> {
  if (limit <= 0) return [];

  if (!normalizedQuery) {
    const rows = await prisma.newsItem.findMany({ where, orderBy, take: limit });
    return rows.map((row) => serializeNewsItem(row));
  }

  const matches: NewsItemDto[] = [];
  let cursorId: string | undefined;
  let scanned = 0;
  while (matches.length < limit && scanned < MAX_SEARCH_SCANNED_ROWS) {
    const rows = await prisma.newsItem.findMany({
      where,
      orderBy,
      take: SEARCH_BATCH_SIZE,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    if (rows.length === 0) break;
    scanned += rows.length;
    const reachedLimit = appendQueryMatches(rows, normalizedQuery, limit, matches);
    if (reachedLimit || rows.length < SEARCH_BATCH_SIZE) break;
    cursorId = rows[rows.length - 1].id;
  }
  return matches;
}

async function attachLinkedLessons(items: NewsItemDto[]): Promise<NewsItemDto[]> {
  const archivedIds = items
    .filter((item) => item.archivedAt !== null)
    .map((item) => item.id);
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
  const seenPairs = new Set<string>();
  for (const row of provenanceRows) {
    if (!row.newsItemId) continue;
    const pairKey = `${row.newsItemId}\0${row.lesson.id}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    const list = byItemId.get(row.newsItemId) ?? [];
    list.push({
      lessonId: row.lesson.id,
      lessonSlug: row.lesson.slug,
      roadmapSlug: row.lesson.roadmap.slug,
      title: row.lesson.title,
    });
    byItemId.set(row.newsItemId, list);
  }

  return items.map((item) =>
    item.archivedAt !== null
      ? { ...item, linkedLessons: byItemId.get(item.id) ?? [] }
      : item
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

export async function queryNewsFeed(
  params: NewsFeedQueryParams = {}
): Promise<NewsFeedResponseDto> {
  const safeLimit = Math.min(Math.max(1, params.limit ?? 50), MAX_FEED_LIMIT);
  const normalizedQuery = params.q ? normalizeTitleForCompare(params.q) : "";
  const sortMode = params.sort ?? "latest";
  const orderBy: Prisma.NewsItemOrderByWithRelationInput[] =
    params.view === "savedArchived"
      ? [{ archivedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }]
      : [{ createdAt: "desc" }, { id: "desc" }];

  const where = buildFeedFilterWhere(params);
  const tagScopeWhere = buildFeedFilterWhere(params, { includeTags: false });
  const probeLimit = safeLimit + 1;

  const loadItems = async (): Promise<NewsItemDto[]> => {
    if (sortMode !== "curated_first" || params.origin) {
      return collectFeedItems(where, probeLimit, normalizedQuery, orderBy);
    }
    // Curated (share/manual) items first, then cron items, each newest first
    const curated = await collectFeedItems(
      { ...where, origin: { not: "cron" } },
      probeLimit,
      normalizedQuery,
      orderBy
    );
    const cron = await collectFeedItems(
      { ...where, origin: "cron" },
      probeLimit - curated.length,
      normalizedQuery,
      orderBy
    );
    return [...curated, ...cron];
  };

  const [items, counts, tags] = await Promise.all([
    loadItems(),
    computeNewsCounts(),
    computeAvailableTags(tagScopeWhere),
  ]);

  const hasMore = items.length > safeLimit;
  const sliced = await attachPublicationTokens(
    await attachLinkedLessons(items.slice(0, safeLimit))
  );

  const duplicateIds = Array.from(
    new Set(
      sliced
        .map((item) => item.possibleDuplicateOfId)
        .filter((id): id is string => Boolean(id))
    )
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
    duplicateTitles,
    hasMore,
  };
}

export async function getNewsItemById(id: string): Promise<NewsItemDto | null> {
  const row = await prisma.newsItem.findUnique({ where: { id } });
  return row ? serializeNewsItem(row) : null;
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
  input: UpdateNewsItemRequest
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
  reviewStatus: UpdateNewsItemRequest["reviewStatus"]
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

export async function updateNewsItem(
  id: string,
  input: UpdateNewsItemRequest
): Promise<NewsItemDto | null> {
  const existing = await prisma.newsItem.findUnique({
    where: { id },
    select: { id: true, reviewStatus: true, dismissedAt: true, archivedAt: true },
  });
  if (!existing) return null;

  const data: Prisma.NewsItemUpdateInput = {};
  if (input.readState !== undefined) {
    data.readState = input.readState;
  }
  applySavedAndArchiveUpdate(data, existing, input);
  if (input.compactSummary !== undefined) {
    data.compactSummary = normalizeNullableText(input.compactSummary);
  }
  applyReviewStatusUpdate(data, existing, input.reviewStatus);
  if (input.tags !== undefined) {
    data.tags = JSON.stringify(normalizeTagList(input.tags, MAX_ITEM_TAGS));
  }
  if (input.personalNote !== undefined) {
    data.personalNote = normalizeNullableText(input.personalNote);
  }

  const updated = await prisma.newsItem.update({
    where: { id },
    data,
  });
  return serializeNewsItem(updated);
}

export async function deleteNewsItem(id: string): Promise<boolean> {
  const existing = await prisma.newsItem.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) return false;

  await prisma.newsItem.delete({ where: { id } });
  return true;
}

export async function markNewsItemsAsRead(params: MarkReadRequest = {}): Promise<number> {
  const result = await prisma.newsItem.updateMany({
    where: {
      ...buildFeedFilterWhere(params),
      readState: "unread",
    },
    data: { readState: "read" },
  });
  return result.count;
}
