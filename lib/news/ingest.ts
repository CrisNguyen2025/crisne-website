import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getNewsRawText, putNewsRawText } from "@/lib/r2-private";
import {
  buildNewsSearchText,
  extractCanonicalEntityKey,
  findPossibleTitleDuplicate,
  normalizeTitleForCompare,
} from "./dedupe";
import { allocateUniqueNewsSlug, buildBaseNewsSlug, isEligibleNewsTitleForSlug } from "./slug";
import {
  type ExtractionMethod,
  ExtractionMethodSchema,
  type IngestJobKind,
  type IngestRequest,
  type IngestStage,
  type JobCompleteRequest,
  type NewsItemDto,
  type SummarizePreset,
  SummarizePresetSchema,
  normalizeTagList,
  parseJsonStringArray,
  serializeNewsItem,
  serializeNewsSummaryMeta,
} from "./schemas";
import { type ResolveUrlOptions, resolveAndValidateUrl } from "./url-guard";
import { notifyNewsWorker } from "./worker-trigger";

const JOB_LEASE_DURATION_MS = 12 * 60_000;

export interface EnqueueNewsOptions extends ResolveUrlOptions {
  skipWake?: boolean;
  preloadedSourceDomains?: string[];
}

export type EnqueueNewsResult =
  | { status: "queued"; item: NewsItemDto; jobId?: string }
  | { status: "duplicate"; item: NewsItemDto; jobId?: string }
  | { status: "skipped_purged" };

export interface ClaimedJobDto {
  jobId: string;
  newsItemId: string;
  kind: IngestJobKind;
  preset: SummarizePreset | null;
  extractionMethod: ExtractionMethod | null;
  sourceUrl: string;
  canonicalUrl: string;
  domain: string;
  platform: string;
  origin: string;
  forceDeep: boolean;
  skipHeavyMedia: boolean;
  feedFallbackText: string | null;
  rawText: string | null;
  attempts: number;
}

function parseOptionalPublishedAt(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function isSkippedByPurgeTombstone(
  origin: string,
  canonicalUrl: string
): Promise<boolean> {
  if (origin !== "cron") return false;
  const tombstone = await prisma.newsDismissedTombstone.findUnique({
    where: { canonicalUrl },
    select: { expiresAt: true },
  });
  return Boolean(tombstone && tombstone.expiresAt > new Date());
}

async function loadActiveSourceDomains(preloadedSourceDomains?: string[]): Promise<string[]> {
  if (preloadedSourceDomains) return preloadedSourceDomains;
  const rows = await prisma.newsSource.findMany({
    where: { enabled: true },
    select: { domain: true },
  });
  return rows.map((s) => s.domain);
}

async function findExistingNewsDuplicate(
  canonicalUrl: string,
  canonicalEntityKey: string | null
): Promise<NewsItemDto | null> {
  const existing = await prisma.newsItem.findUnique({
    where: { canonicalUrl },
  });
  if (existing) return serializeNewsItem(existing);

  if (!canonicalEntityKey) return null;
  const entityExisting = await prisma.newsItem.findFirst({
    where: {
      canonicalEntityKey,
      reviewStatus: { not: "dismissed" },
    },
    orderBy: { createdAt: "desc" },
  });
  return entityExisting ? serializeNewsItem(entityExisting) : null;
}

function resolveInitialReviewStatus(
  origin: IngestRequest["origin"],
  saveImmediately: boolean
): "published" | "draft" {
  if (saveImmediately || origin !== "cron") return "published";
  return "draft";
}

export async function enqueueNewsUrl(
  input: IngestRequest,
  urlOptions: EnqueueNewsOptions = {}
): Promise<EnqueueNewsResult> {
  const sourceDomains = await loadActiveSourceDomains(urlOptions.preloadedSourceDomains);

  const validated = await resolveAndValidateUrl(input.url, {
    ...urlOptions,
    extraAllowedDomains: [...sourceDomains, ...(urlOptions.extraAllowedDomains ?? [])],
  });

  const canonicalEntityKey = extractCanonicalEntityKey(validated.canonicalUrl);
  const duplicateItem = await findExistingNewsDuplicate(validated.canonicalUrl, canonicalEntityKey);
  if (duplicateItem) {
    return { status: "duplicate", item: duplicateItem };
  }

  if (await isSkippedByPurgeTombstone(input.origin, validated.canonicalUrl)) {
    return { status: "skipped_purged" };
  }

  const saveImmediately = Boolean(input.saveImmediately);
  const reviewStatus = resolveInitialReviewStatus(input.origin, saveImmediately);
  const initialTags = normalizeTagList(input.tags ?? [], 5);
  const publishedAt = parseOptionalPublishedAt(input.publishedAt);

  try {
    const created = await prisma.$transaction(async (tx) => {
      if (input.origin !== "cron") {
        await tx.newsDismissedTombstone.deleteMany({
          where: { canonicalUrl: validated.canonicalUrl },
        });
      }
      const initialTitle = input.title ?? validated.canonicalUrl;
      const item = await tx.newsItem.create({
        data: {
          sourceUrl: validated.sourceUrl,
          canonicalUrl: validated.canonicalUrl,
          canonicalEntityKey,
          domain: validated.domain,
          platform: validated.platform,
          origin: input.origin,
          sourceId: input.sourceId ?? null,
          title: initialTitle,
          tags: JSON.stringify(initialTags),
            searchText: buildNewsSearchText({
              title: initialTitle,
              domain: validated.domain,
              tags: initialTags,
            }),
            feedFallbackText: input.feedFallbackText?.trim() || null,
            publishedAt,
            ingestStatus: "queued",
            reviewStatus,
            readState: "unread",
            isSaved: saveImmediately,
          },
        });
        const job = await tx.ingestJob.create({
          data: {
            newsItemId: item.id,
            status: "pending",
            kind: "process",
            forceDeep: Boolean(input.forceDeep),
          },
        });
      return { item, job };
    });

    if (!urlOptions.skipWake) {
      notifyNewsWorker(created.job.id);
    }
    return {
      status: "queued",
      item: serializeNewsItem(created.item),
      jobId: created.job.id,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await prisma.newsItem.findUnique({
        where: { canonicalUrl: validated.canonicalUrl },
      });
      if (raced) {
        return { status: "duplicate", item: serializeNewsItem(raced) };
      }
    }
    throw error;
  }
}

export async function reingestNewsItem(
  newsItemId: string,
  forceDeep = true,
  options: { skipWake?: boolean; kind?: IngestJobKind; preset?: SummarizePreset | null } = {}
): Promise<{ item: NewsItemDto; jobId: string } | null> {
  const existing = await prisma.newsItem.findUnique({
    where: { id: newsItemId },
    select: { id: true },
  });
  if (!existing) return null;

  const jobKind = options.kind ?? "process";
  const preset = options.preset ?? null;

  const updated = await prisma.$transaction(async (tx) => {
    // Supersede any job still pending/running so only the new job can complete the item
    await tx.ingestJob.updateMany({
      where: { newsItemId, status: { in: ["pending", "running"] } },
      data: {
        status: "failed",
        stage: "superseded",
        lockedUntil: null,
        lastError: "Superseded by reingest",
      },
    });
    const item = await tx.newsItem.update({
      where: { id: newsItemId },
      data: {
        ingestStatus: "queued",
        extractionError: null,
      },
    });
    const job = await tx.ingestJob.create({
      data: {
        newsItemId: item.id,
        status: "pending",
        kind: jobKind,
        preset,
        stage: jobKind === "summarize" ? "summarizing" : "queued",
        forceDeep,
      },
    });
    return { item, job };
  });

  if (!options.skipWake) {
    notifyNewsWorker(updated.job.id);
  }
  return { item: serializeNewsItem(updated.item), jobId: updated.job.id };
}

export async function resummarizeNewsItem(
  newsItemId: string,
  preset?: SummarizePreset
): Promise<{ mode: "summarize" | "reingest"; item: NewsItemDto; jobId: string } | null> {
  const existing = await prisma.newsItem.findUnique({
    where: { id: newsItemId },
    select: { id: true, extractedTextR2Key: true, feedFallbackText: true },
  });
  if (!existing) return null;

  const hasSnapshotOrFallback = Boolean(
    existing.extractedTextR2Key?.trim() || existing.feedFallbackText?.trim()
  );
  const mode = hasSnapshotOrFallback ? "summarize" : "reingest";
  const result = await reingestNewsItem(newsItemId, true, {
    kind: hasSnapshotOrFallback ? "summarize" : "process",
    preset: preset ?? null,
  });
  if (!result) return null;
  return { mode, ...result };
}

export async function updateIngestJobStage(
  jobId: string,
  stage: IngestStage
): Promise<{ jobId: string; stage: IngestStage } | null> {
  const res = await prisma.ingestJob.updateMany({
    where: { id: jobId, status: "running" },
    data: {
      stage,
      lockedUntil: new Date(Date.now() + JOB_LEASE_DURATION_MS),
    },
  });
  if (res.count === 0) return null;
  return { jobId, stage };
}

export async function reingestBlockedNewsItems(
  options: { limit?: number; skipWake?: boolean } = {}
): Promise<{ count: number; itemIds: string[] }> {
  const safeLimit = Math.min(Math.max(options.limit ?? 20, 1), 50);
  const candidates = await prisma.newsItem.findMany({
    where: {
      ingestStatus: "partial",
      OR: [
        { extractionError: { contains: "[IP_BLOCKED]" } },
        { extractionError: { contains: "Your IP address is blocked" } },
      ],
      jobs: {
        none: {
          status: { in: ["pending", "running"] },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: safeLimit,
    select: { id: true },
  });

  const itemIds: string[] = [];
  for (const candidate of candidates) {
    const res = await reingestNewsItem(candidate.id, true, { skipWake: true });
    if (res) {
      itemIds.push(candidate.id);
    }
  }
  if (!options.skipWake && itemIds.length > 0) {
    notifyNewsWorker();
  }
  return { count: itemIds.length, itemIds };
}

interface ExpiredLeaseRow {
  id: string;
  newsItemId: string;
  attempts: number;
}

async function reclaimLeaseBucket(
  tx: Prisma.TransactionClient,
  bucket: ExpiredLeaseRow[],
  now: Date,
  exhausted: boolean
): Promise<void> {
  if (bucket.length === 0) return;
  const attemptGuards = bucket.map((job) => ({ id: job.id, attempts: job.attempts }));
  const jobData = exhausted
    ? {
        status: "failed",
        lockedUntil: null,
        lastError: "Worker lease expired after max attempts",
      }
    : {
        status: "pending",
        lockedUntil: null,
        nextRunAt: now,
        lastError: "Previous worker lease expired; re-queued",
      };

  const reclaimed = await tx.ingestJob.updateMany({
    where: {
      status: "running",
      lockedUntil: { lt: now },
      OR: attemptGuards,
    },
    data: jobData,
  });
  if (reclaimed.count === 0) return;

  let newsItemIds: string[];
  if (reclaimed.count === bucket.length) {
    newsItemIds = Array.from(new Set(bucket.map((job) => job.newsItemId)));
  } else {
    const matched = await tx.ingestJob.findMany({
      where: exhausted
        ? {
            status: "failed",
            lockedUntil: null,
            lastError: "Worker lease expired after max attempts",
            OR: attemptGuards,
          }
        : {
            status: "pending",
            lockedUntil: null,
            nextRunAt: now,
            OR: attemptGuards,
          },
      select: { newsItemId: true },
    });
    newsItemIds = Array.from(new Set(matched.map((job) => job.newsItemId)));
  }
  if (newsItemIds.length === 0) return;

  await tx.newsItem.updateMany({
    where: { id: { in: newsItemIds } },
    data: exhausted
      ? {
          ingestStatus: "failed",
          extractionError: "Worker lease expired after max attempts",
        }
      : { ingestStatus: "queued" },
  });
}

async function reclaimExpiredJobLeases(now: Date): Promise<void> {
  const expired = await prisma.ingestJob.findMany({
    where: {
      status: "running",
      lockedUntil: { lt: now },
    },
    select: { id: true, newsItemId: true, attempts: true, maxAttempts: true },
  });
  if (expired.length === 0) return;

  const exhausted = expired.filter((job) => job.attempts >= job.maxAttempts);
  const retryable = expired.filter((job) => job.attempts < job.maxAttempts);

  await prisma.$transaction(async (tx) => {
    await reclaimLeaseBucket(tx, exhausted, now, true);
    await reclaimLeaseBucket(tx, retryable, now, false);
  });
}

export async function claimNextIngestJob(
  supportedKinds: IngestJobKind[] = ["process", "summarize"]
): Promise<ClaimedJobDto | null> {
  const now = new Date();
  await reclaimExpiredJobLeases(now);

  const kinds = supportedKinds.length > 0 ? supportedKinds : (["process"] as IngestJobKind[]);
  const candidate = await prisma.ingestJob.findFirst({
    where: {
      status: "pending",
      nextRunAt: { lte: now },
      kind: { in: kinds },
    },
    orderBy: { createdAt: "asc" },
    include: {
      newsItem: true,
    },
  });

  if (!candidate) return null;

  const jobKind: IngestJobKind = candidate.kind === "summarize" ? "summarize" : "process";
  const initialStage = jobKind === "summarize" ? "summarizing" : "extracting";
  const leaseUntil = new Date(now.getTime() + JOB_LEASE_DURATION_MS);
  const didClaim = await prisma.$transaction(async (tx) => {
    const claimed = await tx.ingestJob.updateMany({
      where: {
        id: candidate.id,
        status: "pending",
      },
      data: {
        status: "running",
        stage: initialStage,
        attempts: { increment: 1 },
        lockedUntil: leaseUntil,
      },
    });
    if (claimed.count === 0) return false;

    await tx.newsItem.update({
      where: { id: candidate.newsItemId },
      data: { ingestStatus: "processing" },
    });
    return true;
  });

  if (!didClaim) return null;

  let rawText: string | null = null;
  if (jobKind === "summarize" && candidate.newsItem.extractedTextR2Key) {
    try {
      rawText = await getNewsRawText(candidate.newsItem.extractedTextR2Key);
    } catch (error) {
      console.error("[news] Failed to load raw snapshot from private R2:", error);
    }
  }

  return {
    jobId: candidate.id,
    newsItemId: candidate.newsItemId,
    kind: jobKind,
    preset: SummarizePresetSchema.safeParse(candidate.preset).data ?? null,
    extractionMethod: ExtractionMethodSchema.safeParse(candidate.newsItem.extractionMethod).data ?? null,
    sourceUrl: candidate.newsItem.sourceUrl,
    canonicalUrl: candidate.newsItem.canonicalUrl,
    domain: candidate.newsItem.domain,
    platform: candidate.newsItem.platform,
    origin: candidate.newsItem.origin,
    forceDeep: candidate.forceDeep,
    skipHeavyMedia: candidate.newsItem.origin === "cron" && !candidate.forceDeep,
    feedFallbackText: candidate.newsItem.feedFallbackText ?? null,
    rawText,
    attempts: candidate.attempts + 1,
  };
}

export class IngestJobConflictError extends Error {
  readonly status = 409;

  constructor(message = "Ingest job is no longer running for this worker attempt") {
    super(message);
    this.name = "IngestJobConflictError";
  }
}

interface IngestOutcomeBuild {
  jobData: Prisma.IngestJobUpdateManyMutationInput;
  itemData: Prisma.NewsItemUpdateInput;
  slugTitleForAllocation: string | null;
}

async function buildIngestOutcomeUpdate(
  job: { id: string; preset: string | null; attempts: number; maxAttempts: number; newsItemId: string; newsItem: { domain: string; personalNote: string | null; tags: string; title: string; author: string | null; thumbnailUrl: string | null; slug: string | null; normalizedTitle: string | null; publishedAt: Date | null } },
  payload: JobCompleteRequest
): Promise<IngestOutcomeBuild> {
  if (payload.outcome === "ready") {
    const existingTags = parseJsonStringArray(job.newsItem.tags);
    const normalizedTags = normalizeTagList([...payload.summary.tags, ...existingTags], 8);
    const normalizedTitle = normalizeTitleForCompare(payload.summary.title);
    const possibleDuplicateOfId = await findPossibleTitleDuplicate({
      excludeId: job.newsItemId,
      title: payload.summary.title,
    });
    const publishedAt = payload.publishedAt ? new Date(payload.publishedAt) : null;
    const slugTitleForAllocation =
      !job.newsItem.slug && isEligibleNewsTitleForSlug(payload.summary.title) ? payload.summary.title : null;

    const resolvedAuthor = payload.author ?? job.newsItem.author;
    const summaryMetaJson = serializeNewsSummaryMeta({
      whyItMatters: payload.summary.whyItMatters ?? null,
      caveats: payload.summary.caveats ?? [],
      codeOrCommands: payload.summary.codeOrCommands ?? [],
      signalLevel: payload.summary.signalLevel ?? null,
      preset: SummarizePresetSchema.safeParse(job.preset).data ?? null,
    });
    return {
      slugTitleForAllocation,
      itemData: {
        title: payload.summary.title,
        author: resolvedAuthor,
        thumbnailUrl: payload.thumbnailUrl ?? job.newsItem.thumbnailUrl,
        tldr: payload.summary.tldr,
        takeaways: JSON.stringify(payload.summary.takeaways),
        summaryMeta: summaryMetaJson,
        tags: JSON.stringify(normalizedTags),
        searchText: buildNewsSearchText({
          title: payload.summary.title,
          tldr: payload.summary.tldr,
          whyItMatters: payload.summary.whyItMatters ?? null,
          caveats: payload.summary.caveats ?? [],
          domain: job.newsItem.domain,
          author: resolvedAuthor,
          personalNote: job.newsItem.personalNote,
          tags: normalizedTags,
        }),
        extractionMethod: payload.extractionMethod,
        extractionError: null,
        ingestStatus: "ready",
        extractedAt: new Date(),
        normalizedTitle,
        possibleDuplicateOfId,
        publishedAt: publishedAt ?? job.newsItem.publishedAt,
      },
      jobData: { status: "done", stage: "done", lockedUntil: null, lastError: null },
    };
  }

  if (payload.outcome === "partial") {
    const resolvedTitle = payload.title?.trim() || job.newsItem.title;
    const normalizedTitle = normalizeTitleForCompare(resolvedTitle);
    const publishedAt = payload.publishedAt ? new Date(payload.publishedAt) : null;
    const slugTitleForAllocation =
      !job.newsItem.slug && isEligibleNewsTitleForSlug(resolvedTitle) ? resolvedTitle : null;

    return {
      slugTitleForAllocation,
      itemData: {
        title: resolvedTitle,
        author: payload.author ?? job.newsItem.author,
        thumbnailUrl: payload.thumbnailUrl ?? job.newsItem.thumbnailUrl,
        extractionMethod: payload.extractionMethod,
        extractionError: payload.extractionError,
        ingestStatus: "partial",
        extractedAt: new Date(),
        normalizedTitle: normalizedTitle || job.newsItem.normalizedTitle,
        publishedAt: publishedAt ?? job.newsItem.publishedAt,
      },
      jobData: { status: "done", stage: "partial", lockedUntil: null, lastError: payload.extractionError },
    };
  }

  if (payload.retryable && job.attempts < job.maxAttempts) {
    const backoffMs = Math.max(1, job.attempts) * 60_000;
    return {
      slugTitleForAllocation: null,
      itemData: { ingestStatus: "queued", extractionError: payload.error },
      jobData: {
        status: "pending",
        stage: "retry_scheduled",
        lockedUntil: null,
        nextRunAt: new Date(Date.now() + backoffMs),
        lastError: payload.error,
      },
    };
  }

  return {
    slugTitleForAllocation: null,
    itemData: { ingestStatus: "failed", extractionError: payload.error },
    jobData: { status: "failed", stage: "failed", lockedUntil: null, lastError: payload.error },
  };
}

async function commitIngestOutcomeAttempt(
  job: { id: string; attempts: number; newsItemId: string; newsItem: { domain: string } },
  outcome: IngestOutcomeBuild,
  attemptIdx: number,
  maxAttempts: number
): Promise<NewsItemDto> {
  let nextSlug: string | undefined;
  if (outcome.slugTitleForAllocation) {
    nextSlug =
      attemptIdx === maxAttempts - 1
        ? `${buildBaseNewsSlug(outcome.slugTitleForAllocation, job.newsItem.domain)}-${job.newsItemId.slice(-6)}`
        : await allocateUniqueNewsSlug(prisma, outcome.slugTitleForAllocation, {
            fallbackDomain: job.newsItem.domain,
            excludeId: job.newsItemId,
          });
  }

  const updatedItem = await prisma.$transaction(async (tx) => {
    const claimed = await tx.ingestJob.updateMany({
      where: { id: job.id, status: "running", attempts: job.attempts },
      data: outcome.jobData,
    });
    if (claimed.count !== 1) {
      throw new IngestJobConflictError();
    }
    return tx.newsItem.update({
      where: { id: job.newsItemId },
      data: nextSlug ? { ...outcome.itemData, slug: nextSlug } : outcome.itemData,
    });
  });

  return serializeNewsItem(updatedItem);
}

async function maybeStoreRawSnapshotKey(
  newsItemId: string,
  payload: JobCompleteRequest
): Promise<string | undefined> {
  const isSuccess = payload.outcome === "ready" || payload.outcome === "partial";
  if (!isSuccess || !payload.rawText?.trim()) return undefined;
  try {
    const r2Key = await putNewsRawText(newsItemId, payload.rawText);
    return r2Key ?? undefined;
  } catch (error) {
    console.error("[news] Failed to upload raw snapshot to private R2:", error);
    return undefined;
  }
}

/**
 * Applies a worker's result to a job it holds. Throws `IngestJobConflictError` when the job is no
 * longer `running` or the reported attempt is stale (lease reclaimed, superseded by reingest, or a
 * duplicate report), so a late report can never overwrite a newer outcome.
 */
export async function completeIngestJob(
  jobId: string,
  payload: JobCompleteRequest
): Promise<NewsItemDto | null> {
  const job = await prisma.ingestJob.findUnique({
    where: { id: jobId },
    include: { newsItem: true },
  });
  if (!job) return null;

  if (
    job.status !== "running" ||
    (payload.attempt !== undefined && payload.attempt !== job.attempts)
  ) {
    throw new IngestJobConflictError();
  }

  const outcome = await buildIngestOutcomeUpdate(job, payload);
  const r2Key = await maybeStoreRawSnapshotKey(job.newsItemId, payload);
  if (r2Key) {
    outcome.itemData.extractedTextR2Key = r2Key;
  }
  const maxAttempts = outcome.slugTitleForAllocation ? 3 : 1;

  for (let attemptIdx = 0; attemptIdx < maxAttempts; attemptIdx++) {
    try {
      return await commitIngestOutcomeAttempt(job, outcome, attemptIdx, maxAttempts);
    } catch (error) {
      const canRetrySlugCollision =
        Boolean(outcome.slugTitleForAllocation) &&
        attemptIdx < maxAttempts - 1 &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002";
      if (!canRetrySlugCollision) throw error;
    }
  }

  throw new Error("Failed to allocate unique NewsItem slug");
}
