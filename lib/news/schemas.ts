import type {
  NewsItem,
  NewsItemAnalysis,
  NewsSource,
  NewsSourceScan,
} from "@prisma/client";
import { z } from "zod";

export const NewsOriginSchema = z.enum(["cron", "share", "manual", "gmail"]);
export type NewsOrigin = z.infer<typeof NewsOriginSchema>;

export const NewsPlatformSchema = z.enum([
  "youtube",
  "tiktok",
  "facebook",
  "article",
  "rss",
]);
export type NewsPlatform = z.infer<typeof NewsPlatformSchema>;

export const NewsSourceTypeSchema = z.enum([
  "rss",
  "tiktok_profile",
  "github_release",
  "youtube_channel",
  "web_changelog",
]);
export type NewsSourceType = z.infer<typeof NewsSourceTypeSchema>;

export const DISCOVERY_SOURCE_TYPES = new Set<NewsSourceType>([
  "tiktok_profile",
  "github_release",
  "youtube_channel",
  "web_changelog",
]);

export function isDiscoverySourceType(
  value: string | null | undefined
): value is Exclude<NewsSourceType, "rss"> {
  return Boolean(value && DISCOVERY_SOURCE_TYPES.has(value as NewsSourceType));
}

export const IngestStatusSchema = z.enum([
  "queued",
  "processing",
  "ready",
  "partial",
  "failed",
]);
export type IngestStatus = z.infer<typeof IngestStatusSchema>;

export const ReviewStatusSchema = z.enum(["draft", "published", "dismissed"]);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

export const ReadStateSchema = z.enum(["unread", "read"]);
export type ReadState = z.infer<typeof ReadStateSchema>;

export const NewsContentTypeTagSchema = z.enum([
  "tip",
  "tutorial",
  "tin-moi",
  "quan-diem",
  "tuyen-dung",
]);
export type NewsContentTypeTag = z.infer<typeof NewsContentTypeTagSchema>;

export const NewsFeedViewSchema = z.enum([
  "inbox",
  "saved",
  "staged",
  "savedArchived",
  "dismissed",
  "done",
  "unread",
  "all",
  "draft",
  "queue",
]);
export type NewsFeedView = z.infer<typeof NewsFeedViewSchema>;

export const NewsFeedSortSchema = z.enum([
  "latest",
  "published_desc",
  "curated_first",
]);
export type NewsFeedSort = z.infer<typeof NewsFeedSortSchema>;

export const ExtractionMethodSchema = z.enum([
  "description",
  "article",
  "captions",
  "whisper",
  "vision",
  "hybrid",
  "metadata_only",
]);
export type ExtractionMethod = z.infer<typeof ExtractionMethodSchema>;

export const AnalysisPassTypeSchema = z.enum([
  "default",
  "whisper",
  "vision",
  "hybrid",
  "preset",
]);
export type AnalysisPassType = z.infer<typeof AnalysisPassTypeSchema>;

export const RawSignalChannelsSchema = z.object({
  caption: z.string().max(60_000).nullable().optional(),
  articleOrCaptions: z.string().max(60_000).nullable().optional(),
  whisperTranscript: z.string().max(60_000).nullable().optional(),
  visionSlides: z.string().max(60_000).nullable().optional(),
});
export type RawSignalChannels = z.infer<typeof RawSignalChannelsSchema>;

const MAX_URL_LENGTH = 2048;

const HttpUrlSchema = z
  .string()
  .trim()
  .max(MAX_URL_LENGTH)
  .url()
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        !parsed.username &&
        !parsed.password
      );
    } catch {
      return false;
    }
  }, "URL must use http or https without credentials");

const OptionalDateStringSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), "Invalid date string")
  .nullable()
  .optional();

export const MAX_TAKEAWAY_LENGTH = 320;

export const SummarizePresetSchema = z.enum([
  "balanced",
  "deep_technical",
  "actionable",
]);
export type SummarizePreset = z.infer<typeof SummarizePresetSchema>;

export const SignalLevelSchema = z.enum(["high", "medium", "low"]);
export type SignalLevel = z.infer<typeof SignalLevelSchema>;

export const NewsCodeSnippetSchema = z.object({
  label: z.string().trim().max(120).nullable().optional(),
  language: z.string().trim().max(24).nullable().optional(),
  code: z.string().trim().min(1).max(600),
});

export const WorkerLlmUsageSchema = z.object({
  provider: z.string().trim().min(1).max(32),
  model: z.string().trim().min(1).max(80),
  inputTokens: z.number().int().min(0).default(0),
  outputTokens: z.number().int().min(0).default(0),
  chunkCalls: z.number().int().min(1).default(1),
  latencyMs: z.number().int().min(0).default(0),
});

export const NewsIdeStageWriteModeSchema = z.enum([
  "append",
  "replace_h2",
  "create_lesson",
]);

export const NewsIdeStageSchema = z.object({
  stagedAt: z.string().trim().min(1).max(64),
  targetTopicSlug: z.string().trim().max(128).nullable().optional(),
  targetLessonId: z.string().trim().max(128).nullable().optional(),
  writeModeHint: NewsIdeStageWriteModeSchema.nullable().optional(),
  note: z.string().trim().max(400).nullable().optional(),
});
export type NewsIdeStage = z.infer<typeof NewsIdeStageSchema>;

export const NewsIdeStageInputSchema = NewsIdeStageSchema.extend({
  stagedAt: z.string().trim().min(1).max(64).optional(),
});

export const NewsSummaryMetaSchema = z.object({
  whyItMatters: z.string().trim().min(5).max(360).nullable().optional(),
  caveats: z
    .array(z.string().trim().min(5).max(280))
    .max(5)
    .optional()
    .default([]),
  codeOrCommands: z.array(NewsCodeSnippetSchema).max(4).optional().default([]),
  signalLevel: SignalLevelSchema.nullable().optional(),
  preset: SummarizePresetSchema.nullable().optional(),
  llmUsage: WorkerLlmUsageSchema.nullable().optional(),
  ideStage: NewsIdeStageSchema.nullable().optional(),
});
export type NewsSummaryMeta = z.infer<typeof NewsSummaryMetaSchema>;

export const ResummarizeRequestSchema = z.object({
  preset: SummarizePresetSchema.optional(),
});

export const AnalyzeNewsItemRequestSchema = z.object({
  passType: AnalysisPassTypeSchema,
  preset: SummarizePresetSchema.optional(),
});
export type AnalyzeNewsItemRequest = z.infer<
  typeof AnalyzeNewsItemRequestSchema
>;

export const ActivateNewsAnalysisRequestSchema = z.object({
  activeAnalysisId: z.string().trim().min(1),
});

export const NewsSummaryOutputSchema = z.object({
  title: z.string().trim().min(3).max(180),
  tldr: z.string().trim().min(10).max(400),
  // Keep in sync with MAX_TAKEAWAY_CHARS / MAX_TAKEAWAYS in news-ingest-worker/news_worker/schemas.py
  takeaways: z
    .array(z.string().trim().min(5).max(MAX_TAKEAWAY_LENGTH))
    .min(1)
    .max(20),
  tags: z.array(z.string().trim().min(1).max(32)).min(1).max(5),
  language: z.enum(["vi", "en", "other"]),
  whyItMatters: z.string().trim().min(5).max(360).nullable().optional(),
  caveats: z.array(z.string().trim().min(5).max(280)).max(5).optional(),
  codeOrCommands: z.array(NewsCodeSnippetSchema).max(4).optional(),
  signalLevel: SignalLevelSchema.nullable().optional(),
});

// "extract": snapshot-only job for Agent-Authored captures, never summarized by the worker (ADR-0035)
export const IngestJobKindSchema = z.enum(["process", "summarize", "extract"]);
export type IngestJobKind = z.infer<typeof IngestJobKindSchema>;

export const IngestStageSchema = z.enum([
  "extracting",
  "whisper",
  "vision",
  "summarizing",
]);
export type IngestStage = z.infer<typeof IngestStageSchema>;

export const IngestRequestSchema = z.object({
  url: z.string().trim().max(MAX_URL_LENGTH).url(),
  origin: NewsOriginSchema.default("manual"),
  title: z.string().trim().min(1).max(240).optional(),
  sourceId: z.string().trim().min(1).optional(),
  forceDeep: z.boolean().optional(),
  saveImmediately: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(5).optional(),
  personalNote: z.string().trim().max(4000).optional(),
  publishedAt: OptionalDateStringSchema,
  feedFallbackText: z.string().trim().max(15_000).optional(),
  // Agent-Authored summary (ADR-0035); same limits as the worker summary
  tldr: NewsSummaryOutputSchema.shape.tldr.optional(),
  takeaways: NewsSummaryOutputSchema.shape.takeaways.optional(),
}).refine((data) => (data.tldr === undefined) === (data.takeaways === undefined), {
  message: "tldr and takeaways must be provided together",
  path: ["takeaways"],
});
export type IngestRequest = z.infer<typeof IngestRequestSchema>;

export const BulkNewsActionTypeSchema = z.enum([
  "save",
  "dismiss",
  "delete",
  "reingest",
  "mark_read",
  "stage_ide",
  "unstage_ide",
]);
export type BulkNewsActionType = z.infer<typeof BulkNewsActionTypeSchema>;

export const BulkNewsActionRequestSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(50),
  action: BulkNewsActionTypeSchema,
});

/** Days between automatic cron pulls of one source. */
export const NEWS_SOURCE_FETCH_INTERVAL_DAYS = [1, 3, 7] as const;
export const FetchIntervalDaysSchema = z.union([
  z.literal(1),
  z.literal(3),
  z.literal(7),
]);

/** Hour of day (Vietnam time, 0-23) at which the hourly cron pulls a due source. */
export const NEWS_SOURCE_DEFAULT_FETCH_HOUR = 7;
export const FetchHourSchema = z.number().int().min(0).max(23);

export const CreateNewsSourceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  feedUrl: HttpUrlSchema,
  domain: z.string().trim().min(1).max(120).optional(),
  sourceType: NewsSourceTypeSchema.optional(),
  maxItemsPerScan: z.number().int().min(1).max(10).optional(),
  enabled: z.boolean().optional().default(true),
  fetchIntervalDays: FetchIntervalDaysSchema.optional(),
  fetchHour: FetchHourSchema.optional(),
  allowExternalLinks: z.boolean().optional(),
  lazySummarize: z.boolean().optional(),
  autoDeepSummarize: z.boolean().optional(),
  crawlSince: OptionalDateStringSchema,
  defaultTopicSlug: z.string().trim().max(80).nullable().optional(),
});
export type CreateNewsSourceRequest = z.infer<typeof CreateNewsSourceSchema>;

export const PreviewNewsSourceSchema = z.object({
  feedUrl: HttpUrlSchema,
});

export const UpdateNewsSourceSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    feedUrl: HttpUrlSchema.optional(),
    domain: z.string().trim().min(1).max(120).optional(),
    sourceType: NewsSourceTypeSchema.optional(),
    maxItemsPerScan: z.number().int().min(1).max(10).optional(),
    enabled: z.boolean().optional(),
    fetchIntervalDays: FetchIntervalDaysSchema.optional(),
    fetchHour: FetchHourSchema.optional(),
    allowExternalLinks: z.boolean().optional(),
    lazySummarize: z.boolean().optional(),
    autoDeepSummarize: z.boolean().optional(),
    crawlSince: OptionalDateStringSchema,
    defaultTopicSlug: z.string().trim().max(80).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });
export type UpdateNewsSourceRequest = z.infer<typeof UpdateNewsSourceSchema>;

export const CronSyncRequestSchema = z
  .object({
    sourceId: z.string().trim().min(1).optional(),
    maxItemsPerSource: z.number().int().min(1).max(30).optional(),
    force: z.boolean().optional(),
    // Owner pulls older posts on purpose: one source only, so a routine scan never backfills
    backfillDays: z.number().int().min(1).max(365).optional(),
  })
  .refine(
    (data) => data.backfillDays === undefined || data.sourceId !== undefined,
    {
      message: "backfillDays chỉ dùng khi quét một nguồn (cần sourceId).",
      path: ["backfillDays"],
    }
  );

export const JobStageUpdateRequestSchema = z.object({
  stage: IngestStageSchema,
});
export const ClaimJobRequestSchema = z.object({
  supportedKinds: z.array(IngestJobKindSchema).min(1).max(4).optional(),
});

export const ReingestRequestSchema = z.object({
  forceDeep: z.boolean().optional().default(true),
});

export const ReingestBlockedRequestSchema = z.object({
  limit: z.number().int().min(1).max(50).optional().default(20),
  skipWake: z.boolean().optional().default(true),
});

export const UpdateNewsItemSchema = z
  .object({
    readState: ReadStateSchema.optional(),
    isSaved: z.boolean().optional(),
    isArchived: z.boolean().optional(),
    compactSummary: z.string().trim().max(320).nullable().optional(),
    reviewStatus: ReviewStatusSchema.optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
    personalNote: z.string().max(4000).nullable().optional(),
    ideStage: NewsIdeStageInputSchema.nullable().optional(),
    title: z.string().trim().min(3).max(180).optional(),
    tldr: z.string().trim().min(10).max(400).nullable().optional(),
    takeaways: z
      .array(z.string().trim().min(5).max(MAX_TAKEAWAY_LENGTH))
      .min(1)
      .max(20)
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });
export type UpdateNewsItemRequest = z.infer<typeof UpdateNewsItemSchema>;

export const MarkReadRequestSchema = z.object({
  view: NewsFeedViewSchema.optional(),
  origin: NewsOriginSchema.optional(),
  tag: z.string().trim().min(1).max(32).optional(),
  contentType: NewsContentTypeTagSchema.optional(),
  sourceId: z.string().trim().min(1).optional(),
  topicSlug: z.string().trim().min(1).max(80).optional(),
  ingestStatus: IngestStatusSchema.optional(),
});
export type MarkReadRequest = z.infer<typeof MarkReadRequestSchema>;

// Attempt number from the claim; optional so older workers keep working
const JobAttemptSchema = z.number().int().min(1).optional();

export const JobCompleteRequestSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("ready"),
    attempt: JobAttemptSchema,
    summary: NewsSummaryOutputSchema,
    extractionMethod: ExtractionMethodSchema,
    author: z.string().trim().max(120).nullable().optional(),
    thumbnailUrl: HttpUrlSchema.nullable().optional(),
    publishedAt: OptionalDateStringSchema,
    rawText: z.string().max(120_000).optional(),
    signals: RawSignalChannelsSchema.optional(),
    llmUsage: WorkerLlmUsageSchema.optional(),
  }),
  z.object({
    outcome: z.literal("partial"),
    attempt: JobAttemptSchema,
    extractionError: z.string().trim().min(1).max(500),
    title: z.string().trim().min(1).max(240).nullable().optional(),
    author: z.string().trim().max(120).nullable().optional(),
    thumbnailUrl: HttpUrlSchema.nullable().optional(),
    publishedAt: OptionalDateStringSchema,
    extractionMethod:
      ExtractionMethodSchema.optional().default("metadata_only"),
    rawText: z.string().max(120_000).optional(),
    signals: RawSignalChannelsSchema.optional(),
  }),
  z.object({
    // Result of an "extract" job: metadata and snapshot only, the Agent-Authored summary stays (ADR-0035)
    outcome: z.literal("extracted"),
    attempt: JobAttemptSchema,
    extractionMethod: ExtractionMethodSchema,
    title: z.string().trim().min(1).max(240).nullable().optional(),
    author: z.string().trim().max(120).nullable().optional(),
    thumbnailUrl: HttpUrlSchema.nullable().optional(),
    publishedAt: OptionalDateStringSchema,
    rawText: z.string().max(120_000).optional(),
    signals: RawSignalChannelsSchema.optional(),
  }),
  z.object({
    outcome: z.literal("failed"),
    attempt: JobAttemptSchema,
    error: z.string().trim().min(1).max(500),
    retryable: z.boolean().optional().default(true),
  }),
]);
export type JobCompleteRequest = z.infer<typeof JobCompleteRequestSchema>;

export interface NewsLinkedLessonDto {
  statementCount?: number;
  lessonId: string;
  lessonSlug: string;
  roadmapSlug: string;
  title: string;
}

export interface NewsItemAnalysisDto {
  id: string;
  newsItemId: string;
  passType: AnalysisPassType;
  extractionMethod: ExtractionMethod;
  preset: SummarizePreset | null;
  label: string;
  title: string;
  tldr: string | null;
  takeaways: string[];
  summaryMeta: NewsSummaryMeta | null;
  isActive: boolean;
  createdAt: string;
}

export interface NewsItemDto {
  id: string;
  sourceUrl: string;
  canonicalUrl: string;
  slug: string | null;
  domain: string;
  platform: NewsPlatform;
  origin: NewsOrigin;
  sourceId: string | null;
  title: string;
  author: string | null;
  thumbnailUrl: string | null;
  tldr: string | null;
  takeaways: string[];
  summaryMeta?: NewsSummaryMeta | null;
  tags: string[];
  personalNote: string | null;
  ingestStatus: IngestStatus;
  reviewStatus: ReviewStatus;
  readState: ReadState;
  isSaved: boolean;
  extractionMethod: ExtractionMethod | null;
  extractionError: string | null;
  possibleDuplicateOfId: string | null;
  publishedAt: string | null;
  triageVersion?: number;
  purgeAfter?: string | null;
  pinned?: boolean;
  remindAt?: string | null;
  dismissedAt: string | null;
  archivedAt: string | null;
  compactSummary: string | null;
  analyses?: NewsItemAnalysisDto[];
  linkedLessons?: NewsLinkedLessonDto[];
  /** Publication token (ADR-0022); set by the feed query only, undefined elsewhere. */
  publicationToken?: string | null;
  /** Latest running/pending IngestJob stage when queued or processing. */
  jobStage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewsCountsDto {
  total: number;
  queued: number;
  processing: number;
  ready: number;
  partial: number;
  blocked?: number;
  failed: number;
  draft: number;
  unread: number;
  saved: number;
  staged?: number;
  savedArchived: number;
  dismissed: number;
  queue: number;
  inbox: number;
  done: number;
}

export interface NewsTagCountDto {
  tag: string;
  count: number;
}

export const NewsShelfSchema = z.enum(["linked", "unlinked", "due", "pinned", "expiring"]);
export interface NewsFeedQueryParams {
  shelf?: z.infer<typeof NewsShelfSchema>;
  archivedFrom?: string;
  archivedTo?: string;
  view?: NewsFeedView;
  origin?: NewsOrigin;
  tag?: string;
  contentType?: NewsContentTypeTag;
  signalLevel?: SignalLevel;
  readState?: ReadState;
  sourceId?: string;
  topicSlug?: string;
  ingestStatus?: IngestStatus;
  agentState?: "unprocessed" | "agent_processed" | "failed";
  q?: string;
  sort?: NewsFeedSort;
  limit?: number;
  cursor?: string;
}

export interface NewsFeedResponseDto {
  items: NewsItemDto[];
  counts: NewsCountsDto;
  tags: NewsTagCountDto[];
  topicCounts?: Record<string, number>;
  duplicateTitles: Record<string, string>;
  hasMore?: boolean;
  nextCursor?: string | null;
}

export interface NewsWorkerStatsDto {
  inFlightJobs?: number;
  maxConcurrency?: number;
  geminiKeysCoolingDown?: number;
  groqKeysCoolingDown?: number;
  pendingIngest: number;
  pendingDiscovery: number;
  failedLast24h: number;
}

export interface NewsWorkerHealthDto {
  configured: boolean;
  status: "ok" | "offline" | "unconfigured";
  stats?: NewsWorkerStatsDto;
}

export interface ShareTikTokProfileDto {
  handle: string;
  profileUrl: string;
  existingSourceId: string | null;
  existingSourceName: string | null;
  existingSourceEnabled: boolean;
  existingAutoDeepSummarize: boolean;
}

export interface NewsSourceDto {
  id: string;
  name: string;
  feedUrl: string;
  domain: string;
  sourceType?: NewsSourceType;
  maxItemsPerScan?: number;
  enabled: boolean;
  fetchIntervalDays: number;
  fetchHour: number;
  /** NewsItems collected from this source (all origins that kept the sourceId). */
  itemCount: number;
  lastFetchedAt: string | null;
  lastError: string | null;
  allowExternalLinks?: boolean;
  lazySummarize?: boolean;
  autoDeepSummarize?: boolean;
  crawlSince?: string | null;
  consecutiveFailures?: number;
  lastSuccessAt?: string | null;
  nextFetchAt?: string | null;
  defaultTopicSlug?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TopicSuggestionConfidence = "high" | "medium";

export interface NewsSourceTopicSuggestionDto {
  slug: string;
  title: string;
  confidence: TopicSuggestionConfidence;
  reason: string;
}

export interface NewsTopicOptionDto {
  slug: string;
  title: string;
  description?: string | null;
}

export interface NewsSourcePreviewCandidateDto {
  url: string;
  title?: string;
  format?: "rss" | "atom" | "json";
}

export interface NewsSourcePreviewSampleItemDto {
  title?: string;
  url: string;
  publishedAt?: string;
}

export interface NewsSourcePreviewDto {
  resolvedFeedUrl: string;
  siteHost: string;
  feedTitle?: string;
  format: "rss" | "atom" | "json" | "tiktok_profile";
  sourceType?: NewsSourceType;
  candidates: NewsSourcePreviewCandidateDto[];
  itemCount: number;
  sampleItems: NewsSourcePreviewSampleItemDto[];
  warnings: string[];
  suggestedTopics?: NewsSourceTopicSuggestionDto[];
  recommendedTopicSlug?: string | null;
}

export interface CronSkippedReasonDto {
  url: string;
  code: string;
}

export interface NewsSourceScanItemDto {
  id: string;
  title: string;
  url: string;
}

export interface CronSyncSourceResult {
  sourceId: string;
  sourceName: string;
  queued: number;
  duplicates: number;
  skippedErrors: number;
  skippedReasons?: CronSkippedReasonDto[];
  queuedItems?: NewsSourceScanItemDto[];
  /** Entries published before the freshness cutoff; returned in the response only, not stored. */
  skippedStale?: number;
  /** Fresh entries dropped by the per-source cap; returned in the response only, not stored. */
  skippedOverCap?: number;
  notModified?: boolean;
  error: string | null;
}

/** What started a scan: the daily Vercel Cron, "Quét ngay" on one source, or "Quét tất cả ngay". */
export const NewsSourceScanTriggerSchema = z.enum([
  "cron",
  "manual",
  "manual_all",
]);
export type NewsSourceScanTrigger = z.infer<typeof NewsSourceScanTriggerSchema>;

export interface NewsSourceScanDto {
  id: string;
  trigger: NewsSourceScanTrigger;
  queued: number;
  duplicates: number;
  skippedErrors: number;
  notModified: boolean;
  error: string | null;
  items: NewsSourceScanItemDto[];
  createdAt: string;
}

export function parseNewsSourceScanItems(
  raw: string | null | undefined
): NewsSourceScanItemDto[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: NewsSourceScanItemDto[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      const id = typeof rec.id === "string" ? rec.id.trim() : "";
      const title = typeof rec.title === "string" ? rec.title.trim() : "";
      const url = typeof rec.url === "string" ? rec.url.trim() : "";
      if (!title || !url) continue;
      items.push({ id, title, url });
    }
    return items;
  } catch {
    return [];
  }
}

export function serializeNewsSourceScan(
  row: NewsSourceScan,
  liveTitles?: ReadonlyMap<string, string>
): NewsSourceScanDto {
  const trigger = NewsSourceScanTriggerSchema.safeParse(row.trigger);
  const items = parseNewsSourceScanItems(row.itemsJson).map((item) => {
    const liveTitle = item.id ? liveTitles?.get(item.id)?.trim() : undefined;
    return liveTitle ? { ...item, title: liveTitle } : item;
  });
  return {
    id: row.id,
    trigger: trigger.success ? trigger.data : "manual",
    queued: row.queued,
    duplicates: row.duplicates,
    skippedErrors: row.skippedErrors,
    notModified: row.notModified,
    error: row.error,
    items,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface CronSyncSummary {
  sourcesProcessed: number;
  totalQueued: number;
  totalDuplicates: number;
  purgedDismissed?: number;
  results: CronSyncSourceResult[];
}

export function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is string =>
        typeof item === "string" && item.trim().length > 0
    );
  } catch {
    return [];
  }
}

export function normalizeTagList(tags: string[], maxTags = 5): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const cleaned = tag.trim().toLowerCase().slice(0, 32);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= maxTags) break;
  }
  return result;
}

export function parseNewsSummaryMeta(
  raw: string | null | undefined
): NewsSummaryMeta | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const validated = NewsSummaryMetaSchema.safeParse(parsed);
    if (!validated.success) return null;
    const data = validated.data;
    const hasContent =
      Boolean(data.whyItMatters) ||
      data.caveats.length > 0 ||
      data.codeOrCommands.length > 0 ||
      Boolean(data.signalLevel) ||
      Boolean(data.preset) ||
      Boolean(data.llmUsage) ||
      Boolean(data.ideStage);
    return hasContent ? data : null;
  } catch {
    return null;
  }
}

export function serializeNewsSummaryMeta(
  meta: Partial<NewsSummaryMeta>
): string | null {
  const validated = NewsSummaryMetaSchema.safeParse(meta);
  if (!validated.success) return null;
  const data = validated.data;
  const hasContent =
    Boolean(data.whyItMatters) ||
    data.caveats.length > 0 ||
    data.codeOrCommands.length > 0 ||
    Boolean(data.signalLevel) ||
    Boolean(data.preset) ||
    Boolean(data.llmUsage) ||
    Boolean(data.ideStage);
  if (!hasContent) return null;
  return JSON.stringify({
    ...(data.whyItMatters ? { whyItMatters: data.whyItMatters } : {}),
    ...(data.caveats.length > 0 ? { caveats: data.caveats } : {}),
    ...(data.codeOrCommands.length > 0
      ? { codeOrCommands: data.codeOrCommands }
      : {}),
    ...(data.signalLevel ? { signalLevel: data.signalLevel } : {}),
    ...(data.preset ? { preset: data.preset } : {}),
    ...(data.llmUsage ? { llmUsage: data.llmUsage } : {}),
    ...(data.ideStage ? { ideStage: data.ideStage } : {}),
  });
}

export function mergeIdeStageIntoSummaryMeta(
  rawSummaryMeta: string | null | undefined,
  stage: NewsIdeStage | null
): string | null {
  const existing = parseNewsSummaryMeta(rawSummaryMeta);
  if (!existing && !stage) return null;
  const next: Partial<NewsSummaryMeta> = {
    ...(existing ?? {}),
    ideStage: stage,
  };
  if (!stage) {
    delete next.ideStage;
  }
  return serializeNewsSummaryMeta(next);
}

export function formatAnalysisRunLabel(
  passType: AnalysisPassType,
  extractionMethod: ExtractionMethod,
  preset?: SummarizePreset | null
): string {
  if (
    passType === "preset" ||
    (preset && preset !== "balanced" && passType === "default")
  ) {
    if (preset === "deep_technical") return "Đào sâu kỹ thuật";
    if (preset === "actionable") return "Thực chiến / Code";
    return "Cân bằng";
  }
  if (passType === "whisper" || extractionMethod === "whisper")
    return "Lời nói (Whisper)";
  if (passType === "vision" || extractionMethod === "vision")
    return "Đọc Slide (Vision)";
  if (passType === "hybrid" || extractionMethod === "hybrid")
    return "Tổng hợp (Hybrid)";
  if (extractionMethod === "captions") return "Mặc định (Captions)";
  if (extractionMethod === "description") return "Mặc định (Mô tả)";
  if (extractionMethod === "article") return "Mặc định (Bài viết)";
  return "Mặc định";
}

export function serializeNewsItemAnalysis(
  row: NewsItemAnalysis
): NewsItemAnalysisDto {
  const passType =
    AnalysisPassTypeSchema.safeParse(row.passType).data ?? "default";
  const extractionMethod =
    ExtractionMethodSchema.safeParse(row.extractionMethod).data ?? "article";
  const preset = SummarizePresetSchema.safeParse(row.preset).data ?? null;
  return {
    id: row.id,
    newsItemId: row.newsItemId,
    passType,
    extractionMethod,
    preset,
    label:
      row.label?.trim() ||
      formatAnalysisRunLabel(passType, extractionMethod, preset),
    title: row.title,
    tldr: row.tldr,
    takeaways: parseJsonStringArray(row.takeaways),
    summaryMeta: parseNewsSummaryMeta(row.summaryMeta),
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

export function parseNewsSourceMaxItems(
  configJson: string | null | undefined,
  fallback = 5
): number {
  if (!configJson) return fallback;
  try {
    const parsed: unknown = JSON.parse(configJson);
    if (!parsed || typeof parsed !== "object") return fallback;
    const raw = (parsed as Record<string, unknown>).maxItemsPerScan;
    if (
      typeof raw === "number" &&
      Number.isInteger(raw) &&
      raw >= 1 &&
      raw <= 10
    ) {
      return raw;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function parseNewsSourceLazySummarize(
  configJson: string | null | undefined
): boolean {
  if (!configJson) return false;
  try {
    const parsed: unknown = JSON.parse(configJson);
    if (!parsed || typeof parsed !== "object") return false;
    return Boolean((parsed as Record<string, unknown>).lazySummarize);
  } catch {
    return false;
  }
}

export function parseNewsSourceAutoDeepSummarize(
  configJson: string | null | undefined
): boolean {
  if (!configJson) return false;
  try {
    const parsed: unknown = JSON.parse(configJson);
    if (!parsed || typeof parsed !== "object") return false;
    const record = parsed as Record<string, unknown>;
    if (record.lazySummarize) return false;
    return Boolean(record.autoDeepSummarize);
  } catch {
    return false;
  }
}

export function parseNewsSourceCrawlSince(
  configJson: string | null | undefined
): string | null {
  if (!configJson) return null;
  try {
    const parsed: unknown = JSON.parse(configJson);
    if (!parsed || typeof parsed !== "object") return null;
    const raw = (parsed as Record<string, unknown>).crawlSince;
    if (typeof raw !== "string" || !raw.trim()) return null;
    const ms = Date.parse(raw.trim());
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  } catch {
    return null;
  }
}

export function serializeNewsItem(
  row: NewsItem,
  linkedLessons?: NewsLinkedLessonDto[]
): NewsItemDto {
  return {
    id: row.id,
    sourceUrl: row.sourceUrl,
    canonicalUrl: row.canonicalUrl,
    slug: row.slug ?? null,
    domain: row.domain,
    platform: (NewsPlatformSchema.safeParse(row.platform).data ?? "article") as NewsPlatform,
    origin: (NewsOriginSchema.safeParse(row.origin).data ?? "manual") as NewsOrigin,
    sourceId: row.sourceId,
    title: row.title,
    author: row.author,
    thumbnailUrl: row.thumbnailUrl,
    tldr: row.tldr,
    takeaways: parseJsonStringArray(row.takeaways),
    summaryMeta: parseNewsSummaryMeta(row.summaryMeta),
    tags: parseJsonStringArray(row.tags),
    personalNote: row.personalNote,
    ingestStatus: (IngestStatusSchema.safeParse(row.ingestStatus).data ?? "queued") as IngestStatus,
    reviewStatus: (ReviewStatusSchema.safeParse(row.reviewStatus).data ??
      "published") as ReviewStatus,
    readState: (ReadStateSchema.safeParse(row.readState).data ?? "unread") as ReadState,
    isSaved: row.isSaved,
    extractionMethod: ExtractionMethodSchema.safeParse(row.extractionMethod).data ?? null,
    extractionError: row.extractionError,
    possibleDuplicateOfId: row.possibleDuplicateOfId,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    triageVersion: row.triageVersion,
    pinned: row.pinned,
    remindAt: row.remindAt?.toISOString() ?? null,
    purgeAfter: row.purgeAfter?.toISOString() ?? null,
    dismissedAt: row.dismissedAt ? row.dismissedAt.toISOString() : null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    compactSummary: row.compactSummary ?? null,
    ...(linkedLessons !== undefined ? { linkedLessons } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeNewsSource(
  row: NewsSource & { _count?: { items: number } }
): NewsSourceDto {
  const sourceType =
    NewsSourceTypeSchema.safeParse(row.sourceType).data ?? "rss";
  return {
    id: row.id,
    name: row.name,
    feedUrl: row.feedUrl,
    domain: row.domain,
    sourceType,
    maxItemsPerScan: parseNewsSourceMaxItems(row.configJson, 5),
    lazySummarize: true,
    autoDeepSummarize: false,
    crawlSince: parseNewsSourceCrawlSince(row.configJson),
    enabled: row.enabled,
    fetchIntervalDays: row.fetchIntervalDays,
    fetchHour: row.fetchHour,
    itemCount: row._count?.items ?? 0,
    lastFetchedAt: row.lastFetchedAt ? row.lastFetchedAt.toISOString() : null,
    lastError: row.lastError,
    allowExternalLinks: row.allowExternalLinks,
    consecutiveFailures: row.consecutiveFailures,
    lastSuccessAt: row.lastSuccessAt ? row.lastSuccessAt.toISOString() : null,
    nextFetchAt: row.nextFetchAt ? row.nextFetchAt.toISOString() : null,
    defaultTopicSlug: row.defaultTopicSlug ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
