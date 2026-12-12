import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { enqueueNewsUrl } from "./ingest";
import { extractTikTokSnowflakePublishedAtMs } from "./platform-feeds";
import {
  type CronSkippedReasonDto,
  type CronSyncSourceResult,
  type NewsSourceScanItemDto,
  type NewsSourceScanTrigger,
  type NewsSourceType,
  NewsSourceScanTriggerSchema,
  NewsSourceTypeSchema,
  isDiscoverySourceType,
  parseNewsSourceCrawlSince,
  parseNewsSourceLazySummarize,
  parseNewsSourceMaxItems,
} from "./schemas";
import { recordNewsSourceScans } from "./source-scans";
import { UrlGuardError } from "./url-guard";
import { notifyNewsWorker } from "./worker-trigger";

const DISCOVERY_LEASE_MS = 3 * 60_000;
const BASE_FAILURE_BACKOFF_MS = 30 * 60_000;
const MAX_FAILURE_BACKOFF_MS = 7 * 24 * 60 * 60_000;

export const DiscoveredItemSchema = z.object({
  url: z.string().trim().min(1).max(2048),
  title: z.string().trim().max(240).nullable().optional(),
  publishedAt: z.string().trim().max(64).nullable().optional(),
  description: z.string().trim().max(4000).nullable().optional(),
});

export const SourceDiscoveryCompleteSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("ready"),
    attempt: z.number().int().min(1).optional(),
    items: z.array(DiscoveredItemSchema).max(20),
  }),
  z.object({
    outcome: z.literal("failed"),
    attempt: z.number().int().min(1).optional(),
    error: z.string().trim().min(1).max(500),
    retryable: z.boolean().optional().default(true),
  }),
]);
export type SourceDiscoveryCompleteRequest = z.infer<typeof SourceDiscoveryCompleteSchema>;

export interface ClaimedSourceDiscoveryJobDto {
  jobId: string;
  sourceId: string;
  sourceName: string;
  sourceType: Exclude<NewsSourceType, "rss">;
  targetUrl: string;
  maxItems: number;
  attempts: number;
}

export class SourceDiscoveryConflictError extends Error {
  readonly status = 409;
  constructor(message = "Source discovery job is no longer active for this attempt") {
    super(message);
    this.name = "SourceDiscoveryConflictError";
  }
}

function computeNextFailureFetchAt(failures: number, nowMs: number): Date {
  const backoff = Math.min(
    BASE_FAILURE_BACKOFF_MS * Math.pow(2, Math.max(0, failures - 1)),
    MAX_FAILURE_BACKOFF_MS
  );
  return new Date(nowMs + backoff);
}

export async function enqueueSourceDiscoveryJob(
  source: { id: string; configJson?: string | null },
  trigger: NewsSourceScanTrigger = "manual",
  maxItemsOverride?: number
): Promise<{ jobId: string; alreadyQueued: boolean }> {
  const now = new Date();
  const active = await prisma.sourceDiscoveryJob.findFirst({
    where: {
      sourceId: source.id,
      OR: [
        { status: "pending" },
        { status: "running", lockedUntil: { gt: now } },
      ],
    },
    select: { id: true },
  });
  if (active) {
    return { jobId: active.id, alreadyQueued: true };
  }

  const configuredMax = parseNewsSourceMaxItems(source.configJson, 5);
  const maxItems = Math.min(10, Math.max(1, maxItemsOverride ?? configuredMax));
  const created = await prisma.sourceDiscoveryJob.create({
    data: {
      sourceId: source.id,
      trigger,
      maxItems,
      status: "pending",
    },
  });
  return { jobId: created.id, alreadyQueued: false };
}

async function reclaimExpiredDiscoveryLeases(now: Date): Promise<void> {
  const expired = await prisma.sourceDiscoveryJob.findMany({
    where: { status: "running", lockedUntil: { lt: now } },
    select: { id: true, attempts: true, maxAttempts: true },
  });
  if (expired.length === 0) return;

  const exhaustedIds = expired.filter((j) => j.attempts >= j.maxAttempts).map((j) => j.id);
  const retryIds = expired.filter((j) => j.attempts < j.maxAttempts).map((j) => j.id);

  await prisma.$transaction([
    ...(exhaustedIds.length > 0
      ? [
          prisma.sourceDiscoveryJob.updateMany({
            where: { id: { in: exhaustedIds }, status: "running" },
            data: { status: "failed", lockedUntil: null, lastError: "Discovery lease expired" },
          }),
        ]
      : []),
    ...(retryIds.length > 0
      ? [
          prisma.sourceDiscoveryJob.updateMany({
            where: { id: { in: retryIds }, status: "running" },
            data: { status: "pending", lockedUntil: null, lastError: "Re-queued after lease expiry" },
          }),
        ]
      : []),
  ]);
}

export async function claimNextSourceDiscoveryJob(): Promise<ClaimedSourceDiscoveryJobDto | null> {
  const now = new Date();
  await reclaimExpiredDiscoveryLeases(now);

  const candidate = await prisma.sourceDiscoveryJob.findFirst({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    include: { source: true },
  });
  if (!candidate) return null;

  const sourceType = NewsSourceTypeSchema.safeParse(candidate.source.sourceType).data ?? "rss";
  if (!isDiscoverySourceType(sourceType)) {
    await prisma.sourceDiscoveryJob.update({
      where: { id: candidate.id },
      data: { status: "failed", lastError: `Unsupported discovery sourceType: ${sourceType}` },
    });
    return null;
  }

  const leaseUntil = new Date(now.getTime() + DISCOVERY_LEASE_MS);
  const claimed = await prisma.sourceDiscoveryJob.updateMany({
    where: { id: candidate.id, status: "pending" },
    data: {
      status: "running",
      attempts: { increment: 1 },
      lockedUntil: leaseUntil,
    },
  });
  if (claimed.count === 0) return null;

  return {
    jobId: candidate.id,
    sourceId: candidate.sourceId,
    sourceName: candidate.source.name,
    sourceType,
    targetUrl: candidate.source.feedUrl,
    maxItems: candidate.maxItems,
    attempts: candidate.attempts + 1,
  };
}

async function handleFailedDiscoveryOutcome(
  job: {
    id: string;
    sourceId: string;
    attempts: number;
    maxAttempts: number;
    source: { name: string; consecutiveFailures: number };
  },
  payload: Extract<SourceDiscoveryCompleteRequest, { outcome: "failed" }>,
  trigger: NewsSourceScanTrigger,
  now: Date
): Promise<CronSyncSourceResult> {
  const canRetry = payload.retryable && job.attempts < job.maxAttempts;
  const claimed = await prisma.sourceDiscoveryJob.updateMany({
    where: { id: job.id, status: "running", attempts: job.attempts },
    data: {
      status: canRetry ? "pending" : "failed",
      lockedUntil: null,
      lastError: payload.error,
    },
  });
  if (claimed.count !== 1) throw new SourceDiscoveryConflictError();

  const failedResult: CronSyncSourceResult = {
    sourceId: job.sourceId,
    sourceName: job.source.name,
    queued: 0,
    duplicates: 0,
    skippedErrors: 0,
    error: payload.error,
  };
  if (canRetry) return failedResult;

  const nextFailures = job.source.consecutiveFailures + 1;
  await prisma.newsSource.update({
    where: { id: job.sourceId },
    data: {
      lastError: payload.error,
      consecutiveFailures: nextFailures,
      nextFetchAt: computeNextFailureFetchAt(nextFailures, now.getTime()),
    },
  });
  await recordNewsSourceScans([failedResult], trigger).catch(() => {});
  return failedResult;
}

export type DiscoveredItemInput = z.infer<typeof DiscoveredItemSchema>;

function parseOptionalPublishedMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Filters discovered items against `crawlSinceMs` (falling back to TikTok Snowflake ID timestamps
 * when `publishedAt` is missing), sorts newest-first, then caps at `maxItems`.
 */
export function filterDiscoveredItemsByCutoff(
  items: DiscoveredItemInput[],
  options: {
    crawlSinceMs: number | null;
    maxItems: number;
    sourceType: NewsSourceType;
  }
): {
  items: DiscoveredItemInput[];
  skippedStale: number;
  skippedOverCap: number;
} {
  const eligible: Array<{
    item: DiscoveredItemInput;
    publishedMs: number | null;
    originalIndex: number;
  }> = [];
  let skippedStale = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const parsedMs = parseOptionalPublishedMs(item.publishedAt);
    const snowflakeMs =
      parsedMs === null && options.sourceType === "tiktok_profile"
        ? extractTikTokSnowflakePublishedAtMs(item.url)
        : null;
    const effectiveMs = parsedMs ?? snowflakeMs;

    if (options.crawlSinceMs !== null) {
      // Fail-closed: when a crawlSince boundary is configured, drop undated or pre-boundary items
      if (effectiveMs === null || effectiveMs < options.crawlSinceMs) {
        skippedStale++;
        continue;
      }
    }

    const normalizedItem: DiscoveredItemInput =
      !item.publishedAt && effectiveMs !== null
        ? { ...item, publishedAt: new Date(effectiveMs).toISOString() }
        : item;
    eligible.push({ item: normalizedItem, publishedMs: effectiveMs, originalIndex: i });
  }

  eligible.sort((a, b) => {
    if (a.publishedMs !== null && b.publishedMs !== null) {
      return b.publishedMs - a.publishedMs || a.originalIndex - b.originalIndex;
    }
    if (a.publishedMs !== null) return -1;
    if (b.publishedMs !== null) return 1;
    return a.originalIndex - b.originalIndex;
  });

  const cap = Math.max(1, options.maxItems);
  const selected = eligible.slice(0, cap).map((entry) => entry.item);
  const skippedOverCap = Math.max(0, eligible.length - selected.length);
  return { items: selected, skippedStale, skippedOverCap };
}

async function enqueueDiscoveredItems(
  items: DiscoveredItemInput[],
  sourceId: string,
  sourceDomain: string,
  preloadedDomains: string[],
  lazySummarize: boolean
) {
  let queued = 0;
  let duplicates = 0;
  let skippedErrors = 0;
  const skippedReasons: CronSkippedReasonDto[] = [];
  const queuedItems: NewsSourceScanItemDto[] = [];

  for (const item of items) {
    try {
      const res = await enqueueNewsUrl(
        {
          url: item.url,
          origin: "cron",
          title: item.title ?? undefined,
          sourceId,
          publishedAt: item.publishedAt ?? undefined,
          feedFallbackText: item.description ?? undefined,
        },
        {
          skipWake: true,
          lazySummarize,
          preloadedSourceDomains: preloadedDomains,
          extraAllowedDomains: [sourceDomain, "tiktok.com", "github.com", "youtube.com", "youtu.be"],
        }
      );
      if (res.status === "queued") {
        queued++;
        queuedItems.push({
          id: res.item.id,
          title: res.item.title,
          url: res.item.canonicalUrl,
        });
      } else {
        duplicates++;
      }
    } catch (err) {
      skippedErrors++;
      if (skippedReasons.length < 5) {
        skippedReasons.push({
          url: item.url,
          code: err instanceof UrlGuardError ? err.code : "INGEST_REJECTED",
        });
      }
    }
  }
  return { queued, duplicates, skippedErrors, skippedReasons, queuedItems };
}

export async function completeSourceDiscoveryJob(
  jobId: string,
  payload: SourceDiscoveryCompleteRequest
): Promise<CronSyncSourceResult | null> {
  const job = await prisma.sourceDiscoveryJob.findUnique({
    where: { id: jobId },
    include: { source: true },
  });
  if (!job) return null;
  if (
    job.status !== "running" ||
    (payload.attempt !== undefined && payload.attempt !== job.attempts)
  ) {
    throw new SourceDiscoveryConflictError();
  }

  const now = new Date();
  const trigger = NewsSourceScanTriggerSchema.safeParse(job.trigger).data ?? "manual";

  if (payload.outcome === "failed") {
    return handleFailedDiscoveryOutcome(job, payload, trigger, now);
  }

  const allEnabled = await prisma.newsSource.findMany({
    where: { enabled: true },
    select: { domain: true },
  });
  const lazySummarize = parseNewsSourceLazySummarize(job.source.configJson);
  const crawlSinceIso = parseNewsSourceCrawlSince(job.source.configJson);
  const crawlSinceMs = crawlSinceIso ? Date.parse(crawlSinceIso) : null;
  const sourceType =
    NewsSourceTypeSchema.safeParse(job.source.sourceType).data ?? "tiktok_profile";
  const filtered = filterDiscoveredItemsByCutoff(payload.items, {
    crawlSinceMs,
    maxItems: job.maxItems,
    sourceType,
  });
  const counts = await enqueueDiscoveredItems(
    filtered.items,
    job.sourceId,
    job.source.domain,
    allEnabled.map((s) => s.domain),
    lazySummarize
  );
  if (counts.queued > 0 && !lazySummarize) {
    notifyNewsWorker();
  }

  const finished = await prisma.sourceDiscoveryJob.updateMany({
    where: { id: job.id, status: "running", attempts: job.attempts },
    data: { status: "done", lockedUntil: null, lastError: null },
  });
  if (finished.count !== 1) throw new SourceDiscoveryConflictError();

  await prisma.newsSource.update({
    where: { id: job.sourceId },
    data: {
      lastFetchedAt: now,
      lastSuccessAt: now,
      consecutiveFailures: 0,
      nextFetchAt: null,
      lastError: null,
    },
  });

  const summaryResult: CronSyncSourceResult = {
    sourceId: job.sourceId,
    sourceName: job.source.name,
    queued: counts.queued,
    duplicates: counts.duplicates,
    skippedErrors: counts.skippedErrors,
    ...(counts.skippedReasons.length > 0 ? { skippedReasons: counts.skippedReasons } : {}),
    ...(counts.queuedItems.length > 0 ? { queuedItems: counts.queuedItems } : {}),
    ...(filtered.skippedStale > 0 ? { skippedStale: filtered.skippedStale } : {}),
    ...(filtered.skippedOverCap > 0 ? { skippedOverCap: filtered.skippedOverCap } : {}),
    error: null,
  };
  await recordNewsSourceScans([summaryResult], trigger).catch(() => {});
  return summaryResult;
}
