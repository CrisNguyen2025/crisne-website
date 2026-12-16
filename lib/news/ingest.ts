import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  getNewsRawText,
  getNewsSignalBundle,
  mergeNewsSignalBundle,
  putNewsRawText,
} from "@/lib/r2-private";
import {
  buildNewsSearchText,
  extractCanonicalEntityKey,
  findPossibleTitleDuplicate,
  normalizeTitleForCompare,
} from "./dedupe";
import {
  allocateUniqueNewsSlug,
  buildBaseNewsSlug,
  isEligibleNewsTitleForSlug,
} from "./slug";
import {
  extractTikTokProfileFromUrl,
  parseTikTokProfileUrl,
} from "./platform-feeds";
import {
  type AnalysisPassType,
  AnalysisPassTypeSchema,
  type AnalyzeNewsItemRequest,
  type ExtractionMethod,
  ExtractionMethodSchema,
  type IngestJobKind,
  type IngestRequest,
  type IngestStage,
  type JobCompleteRequest,
  type NewsItemDto,
  type RawSignalChannels,
  type ShareTikTokProfileDto,
  type SummarizePreset,
  SummarizePresetSchema,
  formatAnalysisRunLabel,
  normalizeTagList,
  parseJsonStringArray,
  serializeNewsItem,
  serializeNewsItemAnalysis,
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
  | {
      status: "queued";
      item: NewsItemDto;
      jobId?: string;
      tiktokProfile?: ShareTikTokProfileDto;
    }
  | {
      status: "duplicate";
      item: NewsItemDto;
      jobId?: string;
      tiktokProfile?: ShareTikTokProfileDto;
    }
  | { status: "skipped_purged" };

const TIKTOK_OEMBED_TIMEOUT_MS = 2_500;

async function fetchTikTokProfileViaOembed(
  canonicalUrl: string,
  fetchFn: typeof fetch = fetch
): Promise<{ handle: string; profileUrl: string } | null> {
  try {
    const endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`;
    const res = await fetchFn(endpoint, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIKTOK_OEMBED_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { author_url?: unknown };
    if (typeof data.author_url !== "string") return null;
    return parseTikTokProfileUrl(data.author_url);
  } catch {
    return null;
  }
}

async function resolveShareTikTokProfile(
  canonicalUrl: string,
  fetchFn?: typeof fetch
): Promise<ShareTikTokProfileDto | undefined> {
  const extracted = extractTikTokProfileFromUrl(canonicalUrl);
  if (extracted?.isProfileRoot) return undefined;

  const profile = extracted
    ? { handle: extracted.handle, profileUrl: extracted.profileUrl }
    : await fetchTikTokProfileViaOembed(canonicalUrl, fetchFn);
  if (!profile) return undefined;

  const sourceDelegate = (
    prisma as typeof prisma & { newsSource?: typeof prisma.newsSource }
  ).newsSource;
  const existing = sourceDelegate?.findUnique
    ? await sourceDelegate
        .findUnique({
          where: { feedUrl: profile.profileUrl },
          select: { id: true, name: true, enabled: true },
        })
        .catch(() => null)
    : null;

  return {
    handle: profile.handle,
    profileUrl: profile.profileUrl,
    existingSourceId: existing?.id ?? null,
    existingSourceName: existing?.name ?? null,
    existingSourceEnabled: Boolean(existing?.enabled),
    existingAutoDeepSummarize: false,
  };
}

export interface ClaimedJobDto {
  jobId: string;
  newsItemId: string;
  kind: IngestJobKind;
  preset: SummarizePreset | null;
  analysisPass: AnalysisPassType | null;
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
  existingSignals: RawSignalChannels | null;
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
  if (await prisma.newsBlockedUrl.findUnique({ where: { canonicalUrl } })) return true;
  const tombstone = await prisma.newsDismissedTombstone.findUnique({
    where: { canonicalUrl },
    select: { expiresAt: true },
  });
  return Boolean(tombstone && tombstone.expiresAt > new Date());
}

async function loadActiveSourceDomains(
  preloadedSourceDomains?: string[]
): Promise<string[]> {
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

function resolveAgentSummary(
  input: IngestRequest
): { tldr: string; takeaways: string[] } | null {
  if (!input.tldr || !input.takeaways) return null;
  return { tldr: input.tldr, takeaways: input.takeaways };
}

function resolveInitialIngestStatus(
  isLazyCron: boolean,
  agentSummary: { tldr: string; takeaways: string[] } | null
): "ready" | "partial" | "queued" {
  // An Agent-Authored item is readable at once; its extract job only adds the snapshot (ADR-0035)
  if (agentSummary) return "ready";
  return isLazyCron ? "partial" : "queued";
}

async function createNewsItemAndOptionalJob(params: {
  input: IngestRequest;
  validated: Awaited<ReturnType<typeof resolveAndValidateUrl>>;
  canonicalEntityKey: string | null;
  saveImmediately: boolean;
  reviewStatus: "published" | "draft";
  initialTags: string[];
  initialPersonalNote: string | null;
  publishedAt: Date | null;
  isLazyCron: boolean;
  agentSummary: { tldr: string; takeaways: string[] } | null;
}) {
  const {
    input,
    validated,
    canonicalEntityKey,
    saveImmediately,
    reviewStatus,
    initialTags,
    initialPersonalNote,
    publishedAt,
    isLazyCron,
    agentSummary,
  } = params;
  return prisma.$transaction(async (tx) => {
    if (input.origin !== "cron") {
      await tx.newsDismissedTombstone.deleteMany({
        where: { canonicalUrl: validated.canonicalUrl },
      });
    }
    const initialTitle = input.title ?? validated.canonicalUrl;
    const fallbackSnippet = input.feedFallbackText?.trim() || null;
    const lazyTldr =
      isLazyCron && fallbackSnippet ? fallbackSnippet.slice(0, 360) : null;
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
        tldr: agentSummary?.tldr ?? lazyTldr,
        ...(agentSummary
          ? { takeaways: JSON.stringify(agentSummary.takeaways) }
          : {}),
        tags: JSON.stringify(initialTags),
        personalNote: initialPersonalNote,
        searchText: buildNewsSearchText({
          title: initialTitle,
          tldr: agentSummary?.tldr ?? lazyTldr,
          domain: validated.domain,
          personalNote: initialPersonalNote,
          tags: initialTags,
        }),
        feedFallbackText: fallbackSnippet,
        publishedAt,
        ingestStatus: resolveInitialIngestStatus(isLazyCron, agentSummary),
        extractionMethod: isLazyCron ? "metadata_only" : null,
        reviewStatus,
        readState: "unread",
        isSaved: saveImmediately,
      },
    });
    if (item.isSaved && item.sourceId) {
      await tx.newsDecision.create({
        data: {
          itemId: item.id,
          sourceId: item.sourceId,
          dismissed: false,
          decidedAt: item.createdAt,
        },
      });
    }
    if (isLazyCron) {
      return { item, job: null };
    }
    const job = await tx.ingestJob.create({
      data: {
        newsItemId: item.id,
        status: "pending",
        kind: agentSummary ? "extract" : "process",
        analysisPass: "default",
        forceDeep: Boolean(input.forceDeep),
      },
    });
    return { item, job };
  });
}

async function resolveDuplicateAfterRace(
  error: unknown,
  canonicalUrl: string,
  tiktokProfile: ShareTikTokProfileDto | undefined
): Promise<EnqueueNewsResult | null> {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return null;
  }
  const raced = await prisma.newsItem.findUnique({ where: { canonicalUrl } });
  if (!raced) return null;
  return {
    status: "duplicate",
    item: serializeNewsItem(raced),
    ...(tiktokProfile ? { tiktokProfile } : {}),
  };
}

export async function enqueueNewsUrl(
  input: IngestRequest,
  urlOptions: EnqueueNewsOptions = {}
): Promise<EnqueueNewsResult> {
  const sourceDomains = await loadActiveSourceDomains(
    urlOptions.preloadedSourceDomains
  );

  const validated = await resolveAndValidateUrl(input.url, {
    ...urlOptions,
    extraAllowedDomains: [
      ...sourceDomains,
      ...(urlOptions.extraAllowedDomains ?? []),
    ],
  });

  const canonicalEntityKey = extractCanonicalEntityKey(validated.canonicalUrl);
  const tiktokProfile =
    input.origin === "share" && validated.platform === "tiktok"
      ? await resolveShareTikTokProfile(validated.canonicalUrl, urlOptions.fetchFn)
      : undefined;
  const duplicateItem = await findExistingNewsDuplicate(
    validated.canonicalUrl,
    canonicalEntityKey
  );
  if (duplicateItem) {
    return {
      status: "duplicate",
      item: duplicateItem,
      ...(tiktokProfile ? { tiktokProfile } : {}),
    };
  }

  if (await isSkippedByPurgeTombstone(input.origin, validated.canonicalUrl)) {
    return { status: "skipped_purged" };
  }

  const saveImmediately = Boolean(input.saveImmediately);
  const reviewStatus = resolveInitialReviewStatus(input.origin, saveImmediately);
  const initialTags = normalizeTagList(input.tags ?? [], 5);
  const initialPersonalNote = input.personalNote?.trim() || null;
  const publishedAt = parseOptionalPublishedAt(input.publishedAt);
  const agentSummary = resolveAgentSummary(input);
  const isLazyCron = input.origin === "cron" && !agentSummary;

  try {
    const created = await createNewsItemAndOptionalJob({
      input,
      validated,
      canonicalEntityKey,
      saveImmediately,
      reviewStatus,
      initialTags,
      initialPersonalNote,
      publishedAt,
      isLazyCron,
      agentSummary,
    });

    if (created.job && !urlOptions.skipWake) {
      notifyNewsWorker(created.job.id);
    }
    return {
      status: "queued",
      item: serializeNewsItem(created.item),
      ...(created.job ? { jobId: created.job.id } : {}),
      ...(tiktokProfile ? { tiktokProfile } : {}),
    };
  } catch (error) {
    const racedResult = await resolveDuplicateAfterRace(
      error,
      validated.canonicalUrl,
      tiktokProfile
    );
    if (racedResult) return racedResult;
    throw error;
  }
}

export async function reingestNewsItem(
  newsItemId: string,
  forceDeep = true,
  options: {
    skipWake?: boolean;
    kind?: IngestJobKind;
    preset?: SummarizePreset | null;
    analysisPass?: AnalysisPassType | null;
  } = {}
): Promise<{ item: NewsItemDto; jobId: string } | null> {
  const existing = await prisma.newsItem.findUnique({
    where: { id: newsItemId },
    select: { id: true, origin: true },
  });
  if (!existing) return null;

  const jobKind = existing.origin === "cron" ? "extract" : options.kind ?? "process";
  const preset = options.preset ?? null;
  const analysisPass =
    options.analysisPass ?? (jobKind === "summarize" ? "preset" : "default");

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
        ...(jobKind === "extract" ? {} : { ingestStatus: "queued" }),
        extractionError: null,
      },
      include: { analyses: { orderBy: { createdAt: "asc" } } },
    });
    const job = await tx.ingestJob.create({
      data: {
        newsItemId: item.id,
        status: "pending",
        kind: jobKind,
        preset: jobKind === "extract" ? null : preset,
        analysisPass: jobKind === "extract" ? "default" : analysisPass,
        stage: jobKind === "summarize" ? "summarizing" : "queued",
        forceDeep: jobKind !== "extract" && forceDeep,
      },
    });
    return { item, job };
  });

  if (!options.skipWake) {
    notifyNewsWorker(updated.job.id);
  }
  const serialized = serializeNewsItem(updated.item);
  if (updated.item.analyses.length > 0) {
    serialized.analyses = updated.item.analyses.map(serializeNewsItemAnalysis);
  }
  return { item: serialized, jobId: updated.job.id };
}

export async function triggerNewsAnalysisPass(
  newsItemId: string,
  input: AnalyzeNewsItemRequest
): Promise<{
  mode: "summarize" | "reingest";
  item: NewsItemDto;
  jobId: string;
} | null> {
  const existing = await prisma.newsItem.findUnique({
    where: { id: newsItemId },
    select: { id: true, origin: true, extractedTextR2Key: true, feedFallbackText: true },
  });
  if (!existing) return null;

  if (existing.origin === "cron") {
    const result = await reingestNewsItem(newsItemId, false, { kind: "extract" });
    return result ? { mode: "reingest", ...result } : null;
  }
  if (input.passType === "preset") {
    const bundle = await getNewsSignalBundle(newsItemId).catch(() => null);
    const hasBundleSignal = Boolean(
      bundle?.articleOrCaptions ||
      bundle?.whisperTranscript ||
      bundle?.visionSlides ||
      bundle?.caption
    );
    const hasSnapshotOrFallback =
      hasBundleSignal ||
      Boolean(
        existing.extractedTextR2Key?.trim() || existing.feedFallbackText?.trim()
      );
    const result = await reingestNewsItem(newsItemId, true, {
      kind: hasSnapshotOrFallback ? "summarize" : "process",
      preset: input.preset ?? "balanced",
      analysisPass: "preset",
    });
    if (!result) return null;
    return {
      mode: hasSnapshotOrFallback ? "summarize" : "reingest",
      ...result,
    };
  }

  const forceDeep = input.passType !== "default";
  const result = await reingestNewsItem(newsItemId, forceDeep, {
    kind: "process",
    preset: input.preset ?? null,
    analysisPass: input.passType,
  });
  if (!result) return null;
  return { mode: "reingest", ...result };
}

export async function resummarizeNewsItem(
  newsItemId: string,
  preset?: SummarizePreset
): Promise<{
  mode: "summarize" | "reingest";
  item: NewsItemDto;
  jobId: string;
} | null> {
  return triggerNewsAnalysisPass(newsItemId, {
    passType: "preset",
    preset: preset ?? "balanced",
  });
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
      reviewStatus: { not: "dismissed" },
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
  kind: string;
}

async function reclaimLeaseBucket(
  tx: Prisma.TransactionClient,
  bucket: ExpiredLeaseRow[],
  now: Date,
  exhausted: boolean
): Promise<void> {
  if (bucket.length === 0) return;
  const attemptGuards = bucket.map((job) => ({
    id: job.id,
    attempts: job.attempts,
  }));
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
  // Lease expiry must not change whether an item has an Agent-authored summary.
  const extractItemIds = new Set(
    bucket.filter((job) => job.kind === "extract").map((job) => job.newsItemId)
  );
  newsItemIds = newsItemIds.filter((id) => !extractItemIds.has(id));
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
    select: {
      id: true,
      newsItemId: true,
      attempts: true,
      maxAttempts: true,
      kind: true,
    },
  });
  if (expired.length === 0) return;

  const exhausted = expired.filter((job) => job.attempts >= job.maxAttempts);
  const retryable = expired.filter((job) => job.attempts < job.maxAttempts);

  await prisma.$transaction(async (tx) => {
    await reclaimLeaseBucket(tx, exhausted, now, true);
    await reclaimLeaseBucket(tx, retryable, now, false);
  });
}

async function loadClaimedJobInputs(
  newsItemId: string,
  jobKind: IngestJobKind,
  r2Key: string | null
): Promise<{
  rawText: string | null;
  existingSignals: RawSignalChannels | null;
}> {
  let existingSignals: RawSignalChannels | null = null;
  try {
    const bundle = await getNewsSignalBundle(newsItemId);
    if (bundle) {
      existingSignals = {
        ...(bundle.caption ? { caption: bundle.caption } : {}),
        ...(bundle.articleOrCaptions
          ? { articleOrCaptions: bundle.articleOrCaptions }
          : {}),
        ...(bundle.whisperTranscript
          ? { whisperTranscript: bundle.whisperTranscript }
          : {}),
        ...(bundle.visionSlides ? { visionSlides: bundle.visionSlides } : {}),
      };
    }
  } catch (error) {
    console.error(
      "[news] Failed to load signal bundle from private R2:",
      error
    );
  }

  let rawText: string | null = null;
  if (jobKind === "summarize" && r2Key) {
    try {
      rawText = await getNewsRawText(r2Key);
    } catch (error) {
      console.error(
        "[news] Failed to load raw snapshot from private R2:",
        error
      );
    }
  }
  return { rawText, existingSignals };
}

export async function claimNextIngestJob(
  supportedKinds: IngestJobKind[] = ["process", "summarize"]
): Promise<ClaimedJobDto | null> {
  const now = new Date();
  await reclaimExpiredJobLeases(now);

  const kinds =
    supportedKinds.length > 0
      ? supportedKinds
      : (["process"] as IngestJobKind[]);
  const candidate = await prisma.ingestJob.findFirst({
    where: {
      status: "pending",
      nextRunAt: { lte: now },
      kind: { in: kinds },
      OR: [{ newsItem: { origin: { not: "cron" } } }, { kind: "extract" }],
    },
    orderBy: { createdAt: "asc" },
    include: { newsItem: true },
  });

  if (!candidate) return null;

  const jobKind: IngestJobKind =
    candidate.kind === "summarize" || candidate.kind === "extract"
      ? candidate.kind
      : "process";
  const initialStage = jobKind === "summarize" ? "summarizing" : "extracting";
  // Snapshot extraction preserves both pending analysis and Agent-authored summaries.
  const keepItemStatus = jobKind === "extract";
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

    if (!keepItemStatus) {
      await tx.newsItem.update({
        where: { id: candidate.newsItemId },
        data: { ingestStatus: "processing" },
      });
    }
    return true;
  });

  if (!didClaim) return null;

  const { rawText, existingSignals } = await loadClaimedJobInputs(
    candidate.newsItemId,
    jobKind,
    candidate.newsItem.extractedTextR2Key
  );
  const parsedPass =
    AnalysisPassTypeSchema.safeParse(candidate.analysisPass).data ?? null;
  const skipHeavyMedia = jobKind === "extract";

  return {
    jobId: candidate.id,
    newsItemId: candidate.newsItemId,
    kind: jobKind,
    preset: SummarizePresetSchema.safeParse(candidate.preset).data ?? null,
    analysisPass: jobKind === "extract" ? "default" : parsedPass,
    extractionMethod:
      ExtractionMethodSchema.safeParse(candidate.newsItem.extractionMethod)
        .data ?? null,
    sourceUrl: candidate.newsItem.sourceUrl,
    canonicalUrl: candidate.newsItem.canonicalUrl,
    domain: candidate.newsItem.domain,
    platform: candidate.newsItem.platform,
    origin: candidate.newsItem.origin,
    forceDeep: jobKind !== "extract" && candidate.forceDeep,
    skipHeavyMedia,
    feedFallbackText: candidate.newsItem.feedFallbackText ?? null,
    rawText,
    existingSignals,
    attempts: candidate.attempts + 1,
  };
}

export class IngestJobConflictError extends Error {
  readonly status = 409;

  constructor(
    message = "Ingest job is no longer running for this worker attempt"
  ) {
    super(message);
    this.name = "IngestJobConflictError";
  }
}

interface IngestOutcomeBuild {
  jobData: Prisma.IngestJobUpdateManyMutationInput;
  itemData: Prisma.NewsItemUpdateInput;
  slugTitleForAllocation: string | null;
  newAnalysis?: {
    passType: AnalysisPassType;
    extractionMethod: ExtractionMethod;
    preset: SummarizePreset | null;
    label: string;
    title: string;
    tldr: string;
    takeaways: string;
    summaryMeta: string | null;
  };
}

function hasExistingSummaryContent(newsItem: {
  tldr: string | null;
  takeaways: string;
}): boolean {
  return Boolean(
    newsItem.tldr?.trim() || parseJsonStringArray(newsItem.takeaways).length > 0
  );
}

type IngestJobContext = {
  kind: string;
  id: string;
  preset: string | null;
  analysisPass: string | null;
  attempts: number;
  maxAttempts: number;
  newsItemId: string;
  newsItem: {
    ingestStatus: string;
    canonicalUrl?: string | null;
    domain: string;
    personalNote: string | null;
    tags: string;
    title: string;
    tldr: string | null;
    takeaways: string;
    summaryMeta: string | null;
    extractionMethod: string | null;
    author: string | null;
    thumbnailUrl: string | null;
    slug: string | null;
    normalizedTitle: string | null;
    publishedAt: Date | null;
  };
};

async function buildReadyIngestOutcome(
  job: IngestJobContext,
  payload: Extract<JobCompleteRequest, { outcome: "ready" }>
): Promise<IngestOutcomeBuild> {
  const existingTags = parseJsonStringArray(job.newsItem.tags);
  const normalizedTags = normalizeTagList(
    [...payload.summary.tags, ...existingTags],
    8
  );
  const normalizedTitle = normalizeTitleForCompare(payload.summary.title);
  const possibleDuplicateOfId = await findPossibleTitleDuplicate({
    excludeId: job.newsItemId,
    title: payload.summary.title,
    canonicalUrl: job.newsItem.canonicalUrl,
  });
  const publishedAt = payload.publishedAt
    ? new Date(payload.publishedAt)
    : null;
  const slugTitleForAllocation =
    !job.newsItem.slug && isEligibleNewsTitleForSlug(payload.summary.title)
      ? payload.summary.title
      : null;

  const resolvedAuthor = payload.author ?? job.newsItem.author;
  const resolvedPreset =
    SummarizePresetSchema.safeParse(job.preset).data ?? null;
  const resolvedPassType =
    AnalysisPassTypeSchema.safeParse(job.analysisPass).data ??
    (resolvedPreset ? "preset" : "default");
  const summaryMetaJson = serializeNewsSummaryMeta({
    whyItMatters: payload.summary.whyItMatters ?? null,
    caveats: payload.summary.caveats ?? [],
    codeOrCommands: payload.summary.codeOrCommands ?? [],
    signalLevel: payload.summary.signalLevel ?? null,
    preset: resolvedPreset,
    llmUsage: payload.llmUsage ?? null,
  });
  const takeawaysJson = JSON.stringify(payload.summary.takeaways);
  return {
    slugTitleForAllocation,
    newAnalysis: {
      passType: resolvedPassType,
      extractionMethod: payload.extractionMethod,
      preset: resolvedPreset,
      label: formatAnalysisRunLabel(
        resolvedPassType,
        payload.extractionMethod,
        resolvedPreset
      ),
      title: payload.summary.title,
      tldr: payload.summary.tldr,
      takeaways: takeawaysJson,
      summaryMeta: summaryMetaJson,
    },
    itemData: {
      title: payload.summary.title,
      author: resolvedAuthor,
      thumbnailUrl: payload.thumbnailUrl ?? job.newsItem.thumbnailUrl,
      tldr: payload.summary.tldr,
      takeaways: takeawaysJson,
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
    jobData: {
      status: "done",
      stage: "done",
      lockedUntil: null,
      lastError: null,
    },
  };
}

function buildPartialIngestOutcome(
  job: IngestJobContext,
  payload: Extract<JobCompleteRequest, { outcome: "partial" }>,
  preserveReady: boolean
): IngestOutcomeBuild {
  const resolvedTitle = preserveReady
    ? job.newsItem.title
    : payload.title?.trim() || job.newsItem.title;
  const normalizedTitle = normalizeTitleForCompare(resolvedTitle);
  const publishedAt = payload.publishedAt
    ? new Date(payload.publishedAt)
    : null;
  const slugTitleForAllocation =
    !job.newsItem.slug && isEligibleNewsTitleForSlug(resolvedTitle)
      ? resolvedTitle
      : null;

  return {
    slugTitleForAllocation,
    itemData: {
      title: resolvedTitle,
      author: payload.author ?? job.newsItem.author,
      thumbnailUrl: payload.thumbnailUrl ?? job.newsItem.thumbnailUrl,
      ...(preserveReady ? {} : { extractionMethod: payload.extractionMethod }),
      extractionError: payload.extractionError,
      ingestStatus: preserveReady ? "ready" : "partial",
      extractedAt: new Date(),
      normalizedTitle: normalizedTitle || job.newsItem.normalizedTitle,
      publishedAt: publishedAt ?? job.newsItem.publishedAt,
    },
    jobData: {
      status: "done",
      stage: "partial",
      lockedUntil: null,
      lastError: payload.extractionError,
    },
  };
}

function buildExtractedIngestOutcome(
  job: IngestJobContext,
  payload: Extract<JobCompleteRequest, { outcome: "extracted" }>
): IngestOutcomeBuild {
  // The URL stands in as title until something better arrives; an Agent-Authored title is kept
  const hasPlaceholderTitle = job.newsItem.title === job.newsItem.canonicalUrl;
  const resolvedTitle =
    hasPlaceholderTitle && payload.title?.trim()
      ? payload.title.trim()
      : job.newsItem.title;
  const publishedAt = payload.publishedAt
    ? new Date(payload.publishedAt)
    : null;
  const slugTitleForAllocation =
    !job.newsItem.slug && isEligibleNewsTitleForSlug(resolvedTitle)
      ? resolvedTitle
      : null;
  const resolvedAuthor = payload.author ?? job.newsItem.author;
  const tags = parseJsonStringArray(job.newsItem.tags);

  return {
    slugTitleForAllocation,
    itemData: {
      title: resolvedTitle,
      author: resolvedAuthor,
      thumbnailUrl: payload.thumbnailUrl ?? job.newsItem.thumbnailUrl,
      searchText: buildNewsSearchText({
        title: resolvedTitle,
        tldr: job.newsItem.tldr,
        domain: job.newsItem.domain,
        author: resolvedAuthor,
        personalNote: job.newsItem.personalNote,
        tags,
      }),
      extractionMethod: payload.extractionMethod,
      extractionError: null,
      ingestStatus: job.newsItem.ingestStatus === "ready" ? "ready" : "partial",
      extractedAt: new Date(),
      normalizedTitle:
        normalizeTitleForCompare(resolvedTitle) || job.newsItem.normalizedTitle,
      publishedAt: publishedAt ?? job.newsItem.publishedAt,
    },
    jobData: {
      status: "done",
      stage: "done",
      lockedUntil: null,
      lastError: null,
    },
  };
}

async function buildIngestOutcomeUpdate(
  job: IngestJobContext,
  payload: JobCompleteRequest
): Promise<IngestOutcomeBuild> {
  if (payload.outcome === "ready") {
    return buildReadyIngestOutcome(job, payload);
  }
  if (payload.outcome === "extracted") {
    return buildExtractedIngestOutcome(job, payload);
  }

  // A feed excerpt in tldr does not constitute an Agent-authored analysis.
  const preserveReady = job.kind === "extract"
    ? job.newsItem.ingestStatus === "ready"
    : hasExistingSummaryContent(job.newsItem);
  if (payload.outcome === "partial") {
    return buildPartialIngestOutcome(job, payload, preserveReady);
  }

  if (payload.retryable && job.attempts < job.maxAttempts) {
    const backoffMs = Math.max(1, job.attempts) * 60_000;
    return {
      slugTitleForAllocation: null,
      itemData: { ...(job.kind === "extract" ? {} : { ingestStatus: "queued" }), extractionError: payload.error },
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
    itemData: {
      ingestStatus: preserveReady ? "ready" : "failed",
      extractionError: payload.error,
    },
    jobData: {
      status: "failed",
      stage: "failed",
      lockedUntil: null,
      lastError: payload.error,
    },
  };
}

async function commitIngestOutcomeAttempt(
  job: {
    id: string;
    attempts: number;
    newsItemId: string;
    newsItem: {
      domain: string;
      title: string;
      tldr: string | null;
      takeaways: string;
      summaryMeta: string | null;
      extractionMethod: string | null;
    };
  },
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

    if (outcome.newAnalysis) {
      const existingCount = await tx.newsItemAnalysis.count({
        where: { newsItemId: job.newsItemId },
      });
      if (existingCount === 0 && hasExistingSummaryContent(job.newsItem)) {
        const legacyMethod =
          ExtractionMethodSchema.safeParse(job.newsItem.extractionMethod)
            .data ?? "article";
        await tx.newsItemAnalysis.create({
          data: {
            newsItemId: job.newsItemId,
            passType: "default",
            extractionMethod: legacyMethod,
            preset: null,
            label: formatAnalysisRunLabel("default", legacyMethod, null),
            title: job.newsItem.title,
            tldr: job.newsItem.tldr,
            takeaways: job.newsItem.takeaways,
            summaryMeta: job.newsItem.summaryMeta,
            isActive: false,
          },
        });
      }
      await tx.newsItemAnalysis.updateMany({
        where: { newsItemId: job.newsItemId, isActive: true },
        data: { isActive: false },
      });
      await tx.newsItemAnalysis.create({
        data: {
          newsItemId: job.newsItemId,
          passType: outcome.newAnalysis.passType,
          extractionMethod: outcome.newAnalysis.extractionMethod,
          preset: outcome.newAnalysis.preset,
          label: outcome.newAnalysis.label,
          title: outcome.newAnalysis.title,
          tldr: outcome.newAnalysis.tldr,
          takeaways: outcome.newAnalysis.takeaways,
          summaryMeta: outcome.newAnalysis.summaryMeta,
          isActive: true,
        },
      });
    }

    return tx.newsItem.update({
      where: { id: job.newsItemId },
      data: nextSlug
        ? { ...outcome.itemData, slug: nextSlug }
        : outcome.itemData,
      include: { analyses: { orderBy: { createdAt: "asc" } } },
    });
  });

  const dto = serializeNewsItem(updatedItem);
  if (updatedItem.analyses.length > 0) {
    dto.analyses = updatedItem.analyses.map(serializeNewsItemAnalysis);
  }
  return dto;
}

async function maybeStoreRawSnapshotKey(
  newsItemId: string,
  payload: JobCompleteRequest
): Promise<string | undefined> {
  const isSuccess =
    payload.outcome === "ready" ||
    payload.outcome === "partial" ||
    payload.outcome === "extracted";
  if (!isSuccess) return undefined;
  try {
    if (payload.signals) {
      const merged = await mergeNewsSignalBundle(newsItemId, payload.signals);
      if (merged.textKey) return merged.textKey;
    }
    if (payload.rawText?.trim()) {
      const r2Key = await putNewsRawText(newsItemId, payload.rawText);
      return r2Key ?? undefined;
    }
    return undefined;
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

  if (job.kind === "extract" && payload.outcome === "ready") {
    throw new IngestJobConflictError("Snapshot jobs cannot replace Agent analysis");
  }
  const outcome = await buildIngestOutcomeUpdate(job, payload);
  const r2Key = await maybeStoreRawSnapshotKey(job.newsItemId, payload);
  if (r2Key) {
    outcome.itemData.extractedTextR2Key = r2Key;
  }
  const maxAttempts = outcome.slugTitleForAllocation ? 3 : 1;

  for (let attemptIdx = 0; attemptIdx < maxAttempts; attemptIdx++) {
    try {
      return await commitIngestOutcomeAttempt(
        job,
        outcome,
        attemptIdx,
        maxAttempts
      );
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
