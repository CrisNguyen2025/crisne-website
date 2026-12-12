import type { EnqueueNewsResult } from "@/lib/news/ingest";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";
import {
  type ArchiveNewsBatchResponse,
  type DraftLessonRequest,
  type DraftResult,
  MAX_ARCHIVE_BATCH_IDS,
  MAX_BATCH_SOURCES,
  MAX_COMPACT_SUMMARY_LENGTH,
  MAX_MATCH_BATCH_IDS,
  MAX_STATEMENTS_PER_BATCH,
  type ProcessBatchRequest,
  type ProcessBatchResponse,
} from "@/lib/provenance/schemas";
import {
  NEWS_SOURCE_DEFAULT_FETCH_HOUR,
  type AnalyzeNewsItemRequest,
  type BulkNewsActionType,
  type CreateNewsSourceRequest,
  type CronSyncSummary,
  type MarkReadRequest,
  type NewsFeedQueryParams,
  type NewsFeedResponseDto,
  type NewsItemDto,
  type NewsOrigin,
  type NewsSourceDto,
  type NewsSourceScanDto,
  type NewsSourcePreviewCandidateDto,
  type NewsSourcePreviewDto,
  type NewsWorkerHealthDto,
  type ShareTikTokProfileDto,
  type SummarizePreset,
  type UpdateNewsItemRequest,
  type UpdateNewsSourceRequest,
} from "@/lib/news/schemas";

export interface IngestApiError {
  error: string;
  code?: string;
}

interface ValidationIssueLike {
  path?: unknown[];
  code?: string;
  maximum?: number;
  message?: string;
}

const VALIDATION_KEY_LABELS: Record<string, (issue: ValidationIssueLike) => string> = {
  newsItemIds: (issue) =>
    issue.code === "too_big"
      ? `Tối đa ${issue.maximum ?? MAX_MATCH_BATCH_IDS} bài mỗi lần đối chiếu Cbot.`
      : "Danh sách bài đối chiếu chưa hợp lệ.",
  sources: (issue) => {
    if (issue.message?.includes("statements")) {
      return `Tối đa ${MAX_STATEMENTS_PER_BATCH} ý mỗi lần tổng hợp Lesson.`;
    }
    return issue.code === "too_big"
      ? `Chỉ gom tối đa ${issue.maximum ?? MAX_BATCH_SOURCES} bài vào 1 Lesson mỗi lượt.`
      : "Danh sách bài nguồn chưa hợp lệ.";
  },
  compactSummary: () => `Bản nén Compact tối đa ${MAX_COMPACT_SUMMARY_LENGTH} ký tự.`,
  title: () => "Tiêu đề Lesson cần từ 1 đến 240 ký tự.",
  roadmapSlug: () => "Hãy chọn Topic đích.",
  newTopicTitle: () => "Tên Topic mới cần từ 1 đến 120 ký tự.",
  lessonId: () => "Hãy chọn Lesson đích.",
  statements: () => "Chọn ít nhất 1 ý và không quá 10 ý mỗi bài.",
  text: () => "Mỗi ý đưa vào cần từ 1 đến 1000 ký tự.",
  excerpt: () => "Đoạn trích gốc không hợp lệ (tối đa 1000 ký tự).",
};

function formatValidationIssues(rawIssues: unknown): string {
  if (!Array.isArray(rawIssues) || rawIssues.length === 0) {
    return "Dữ liệu gửi lên chưa hợp lệ. Kiểm tra lại các mục đang chọn.";
  }
  const first = rawIssues[0] as ValidationIssueLike;
  const pathKeys = Array.isArray(first.path) ? first.path.map(String) : [];
  for (let i = pathKeys.length - 1; i >= 0; i--) {
    const formatter = VALIDATION_KEY_LABELS[pathKeys[i]];
    if (formatter) return formatter(first);
  }
  return "Dữ liệu gửi lên chưa hợp lệ. Kiểm tra lại các mục đang chọn.";
}

async function parseErrorMessage(res: Response, fallback: string): Promise<IngestApiError> {
  try {
    const data = (await res.json()) as Partial<IngestApiError> & { issues?: unknown };
    const code = typeof data.code === "string" ? data.code : undefined;
    if (data.error === "Validation failed") {
      return { error: formatValidationIssues(data.issues), code };
    }
    return {
      error: typeof data.error === "string" && data.error ? data.error : fallback,
      code,
    };
  } catch {
    return { error: fallback };
  }
}

export async function fetchNewsFeed(
  params: NewsFeedQueryParams = {}
): Promise<NewsFeedResponseDto> {
  const qs = new URLSearchParams();
  if (params.view) qs.set("view", params.view);
  if (params.origin) qs.set("origin", params.origin);
  if (params.tag) qs.set("tag", params.tag);
  if (params.contentType) qs.set("contentType", params.contentType);
  if (params.signalLevel) qs.set("signal", params.signalLevel);
  if (params.readState) qs.set("readState", params.readState);
  if (params.sourceId) qs.set("sourceId", params.sourceId);
  if (params.topicSlug) qs.set("topic", params.topicSlug);
  if (params.ingestStatus) qs.set("ingestStatus", params.ingestStatus);
  if (params.q) qs.set("q", params.q);
  if (params.sort) qs.set("sort", params.sort);
  if (params.cursor) qs.set("cursor", params.cursor);
  qs.set("limit", String(params.limit ?? 50));

  const res = await fetch(`/api/news?${qs.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không tải được danh sách tin.");
    throw new Error(err.error);
  }
  return (await res.json()) as NewsFeedResponseDto;
}

export async function ingestNewsUrl(payload: {
  url: string;
  origin?: NewsOrigin;
  forceDeep?: boolean;
  saveImmediately?: boolean;
  tags?: string[];
  personalNote?: string;
}): Promise<EnqueueNewsResult> {
  const res = await fetch("/api/ingest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: payload.url,
      origin: payload.origin ?? "manual",
      forceDeep: payload.forceDeep ?? false,
      ...(payload.saveImmediately ? { saveImmediately: true } : {}),
      ...(payload.tags && payload.tags.length > 0 ? { tags: payload.tags } : {}),
      ...(payload.personalNote?.trim() ? { personalNote: payload.personalNote.trim() } : {}),
    }),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể đưa URL vào hàng đợi.");
    const error = new Error(err.error) as Error & { code?: string };
    error.code = err.code;
    throw error;
  }
  return (await res.json()) as EnqueueNewsResult;
}

export async function updateNewsItem(
  id: string,
  patch: UpdateNewsItemRequest
): Promise<{ item: NewsItemDto }> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể cập nhật bài tin.");
    throw new Error(err.error);
  }
  return (await res.json()) as { item: NewsItemDto };
}

export interface MatchBatchLessonsResponse {
  results: Record<string, MatchLessonsResponseDto>;
  failedIds: string[];
}

const MATCH_BATCH_CHUNK_SIZE = 20;

function chunkList<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function matchNewsBatchLessons(
  newsItemIds: string[]
): Promise<MatchBatchLessonsResponse> {
  const uniqueIds = Array.from(new Set(newsItemIds));
  if (uniqueIds.length === 0) return { results: {}, failedIds: [] };

  const chunks = chunkList(uniqueIds, MATCH_BATCH_CHUNK_SIZE);
  const results: Record<string, MatchLessonsResponseDto> = {};
  const failedIds: string[] = [];
  let lastErrorMessage: string | null = null;

  for (const chunk of chunks) {
    const res = await fetch("/api/news/match-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newsItemIds: chunk }),
    });
    if (!res.ok) {
      const err = await parseErrorMessage(res, "Không thể lấy gợi ý nhóm từ Cbot.");
      lastErrorMessage = err.error;
      failedIds.push(...chunk);
      continue;
    }
    const payload = (await res.json()) as MatchBatchLessonsResponse;
    Object.assign(results, payload.results);
    failedIds.push(...payload.failedIds);
  }

  if (Object.keys(results).length === 0 && lastErrorMessage) {
    throw new Error(lastErrorMessage);
  }
  return { results, failedIds };
}

export async function archiveNewsItems(
  items: { newsItemId: string; compactSummary?: string | null }[]
): Promise<ArchiveNewsBatchResponse> {
  let archivedCount = 0;
  for (const chunk of chunkList(items, MAX_ARCHIVE_BATCH_IDS)) {
    const res = await fetch("/api/news/archive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: chunk }),
    });
    if (!res.ok) {
      const err = await parseErrorMessage(res, "Không thể lưu trữ các bài đã chọn.");
      throw new Error(err.error);
    }
    const data = (await res.json()) as ArchiveNewsBatchResponse;
    archivedCount += data.archivedCount;
  }
  return { archivedCount };
}

export type ProcessBatchResult =
  | ({ kind: "created" } & ProcessBatchResponse)
  | { kind: "duplicate"; existing: { id: string; title: string } }
  | { kind: "already_integrated" }
  | { kind: "error"; message: string };

export type DraftLessonResponse =
  | {
      mode: "draft";
      draft: DraftResult;
      lessonContent: string;
      lessonUpdatedAt: string | null;
    }
  | {
      mode: "raw";
      reason: "unavailable" | "invalid_draft" | "timeout";
      lessonContent: string;
      lessonUpdatedAt: string | null;
    };

export async function draftNewsLesson(
  payload: DraftLessonRequest
): Promise<DraftLessonResponse> {
  try {
    const res = await fetch("/api/news/draft-lesson", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return {
        mode: "raw",
        reason: "unavailable",
        lessonContent: "",
        lessonUpdatedAt: null,
      };
    }
    return (await res.json()) as DraftLessonResponse;
  } catch {
    return {
      mode: "raw",
      reason: "unavailable",
      lessonContent: "",
      lessonUpdatedAt: null,
    };
  }
}

export async function processNewsBatch(
  payload: ProcessBatchRequest
): Promise<ProcessBatchResult> {
  const res = await fetch("/api/news/process-batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.status === 201) {
    return { kind: "created", ...((await res.json()) as ProcessBatchResponse) };
  }
  if (res.status === 409) {
    const data = (await res.json().catch(() => ({}))) as {
      code?: string;
      error?: string;
      existing?: { id: string; title: string };
    };
    if (data.code === "DUPLICATE" && data.existing) {
      return { kind: "duplicate", existing: data.existing };
    }
    if (data.code === "ALREADY_INTEGRATED") return { kind: "already_integrated" };
    return { kind: "error", message: data.error || "Có bài chưa sẵn sàng để tổng hợp." };
  }
  const err = await parseErrorMessage(res, "Không thể tổng hợp các bài đã chọn.");
  return { kind: "error", message: err.error };
}

export async function reingestNewsItem(
  id: string,
  forceDeep = true
): Promise<{ item: NewsItemDto; jobId: string }> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}/reingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ forceDeep }),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể xếp hàng phân tích lại.");
    throw new Error(err.error);
  }
  return (await res.json()) as { item: NewsItemDto; jobId: string };
}

export async function fetchNewsSources(): Promise<{ sources: NewsSourceDto[] }> {
  const res = await fetch("/api/news/sources", { cache: "no-store" });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không tải được danh sách nguồn RSS.");
    throw new Error(err.error);
  }
  return (await res.json()) as { sources: NewsSourceDto[] };
}

export async function fetchNewsSourceScans(
  sourceId: string
): Promise<{ scans: NewsSourceScanDto[] }> {
  const res = await fetch(`/api/news/sources/${encodeURIComponent(sourceId)}/scans`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không tải được lịch sử quét.");
    throw new Error(err.error);
  }
  return (await res.json()) as { scans: NewsSourceScanDto[] };
}

export async function createNewsSource(
  payload: CreateNewsSourceRequest
): Promise<{ source: NewsSourceDto }> {
  const res = await fetch("/api/news/sources", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể tạo nguồn RSS.");
    throw new Error(err.error);
  }
  return (await res.json()) as { source: NewsSourceDto };
}

export async function followTikTokNewsSource(
  profile: ShareTikTokProfileDto
): Promise<{ source: NewsSourceDto | null; alreadyExists: boolean }> {
  if (profile.existingSourceId) {
    const updated = await updateNewsSource(profile.existingSourceId, {
      enabled: true,
      autoDeepSummarize: true,
      lazySummarize: false,
    });
    return { source: updated.source, alreadyExists: false };
  }

  const res = await fetch("/api/news/sources", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: `TikTok ${profile.handle}`,
      feedUrl: profile.profileUrl,
      domain: "tiktok.com",
      sourceType: "tiktok_profile",
      enabled: true,
      maxItemsPerScan: 5,
      fetchIntervalDays: 1,
      fetchHour: NEWS_SOURCE_DEFAULT_FETCH_HOUR,
      autoDeepSummarize: true,
      lazySummarize: false,
    }),
  });
  if (res.status === 409) {
    return { source: null, alreadyExists: true };
  }
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể lưu nguồn TikTok.");
    throw new Error(err.error);
  }
  const data = (await res.json()) as { source: NewsSourceDto };
  return { source: data.source, alreadyExists: false };
}

/** Thrown by previewNewsSource; `suggestions` lists feeds found on pages the checked page links to. */
export class NewsSourcePreviewError extends Error {
  readonly code?: string;
  readonly suggestions: NewsSourcePreviewCandidateDto[];

  constructor(message: string, code?: string, suggestions: NewsSourcePreviewCandidateDto[] = []) {
    super(message);
    this.name = "NewsSourcePreviewError";
    this.code = code;
    this.suggestions = suggestions;
  }
}

export async function previewNewsSource(feedUrl: string): Promise<NewsSourcePreviewDto> {
  const res = await fetch("/api/news/sources/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ feedUrl }),
  });
  if (!res.ok) {
    let body: { error?: unknown; code?: unknown; suggestions?: unknown } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      // Non-JSON error body: fall back to the generic message
    }
    throw new NewsSourcePreviewError(
      typeof body.error === "string" && body.error ? body.error : "Không thể kiểm tra nguồn RSS.",
      typeof body.code === "string" ? body.code : undefined,
      Array.isArray(body.suggestions) ? (body.suggestions as NewsSourcePreviewCandidateDto[]) : []
    );
  }
  return (await res.json()) as NewsSourcePreviewDto;
}

export async function updateNewsSource(
  id: string,
  patch: UpdateNewsSourceRequest
): Promise<{ source: NewsSourceDto }> {
  const res = await fetch(`/api/news/sources/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể cập nhật nguồn RSS.");
    throw new Error(err.error);
  }
  return (await res.json()) as { source: NewsSourceDto };
}

export async function deleteNewsSource(id: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/news/sources/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể xoá nguồn RSS.");
    throw new Error(err.error);
  }
  return (await res.json()) as { deleted: boolean };
}

export async function deleteNewsItem(id: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể xoá bài tin.");
    throw new Error(err.error);
  }
  return (await res.json()) as { deleted: boolean };
}

export async function bulkNewsAction(
  ids: string[],
  action: BulkNewsActionType
): Promise<{ affectedCount: number }> {
  const res = await fetch("/api/news/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, action }),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể thực hiện thao tác hàng loạt.");
    throw new Error(err.error);
  }
  return (await res.json()) as { affectedCount: number };
}

export async function markNewsItemsAsRead(
  payload: MarkReadRequest = {}
): Promise<{ updated: number }> {
  const res = await fetch("/api/news/mark-read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể đánh dấu đã đọc.");
    throw new Error(err.error);
  }
  return (await res.json()) as { updated: number };
}

export async function reingestBlockedNewsItems(
  payload: { limit?: number; skipWake?: boolean } = {}
): Promise<{ count: number; itemIds: string[] }> {
  const res = await fetch("/api/news/reingest-blocked", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể xếp hàng lại các bài bị chặn IP.");
    throw new Error(err.error);
  }
  return (await res.json()) as { count: number; itemIds: string[] };
}

export async function fetchNewsWorkerHealth(): Promise<NewsWorkerHealthDto> {
  const res = await fetch("/api/news/worker-health?includeStats=1", { cache: "no-store" });
  if (!res.ok) {
    return { configured: true, status: "offline" };
  }
  return (await res.json()) as NewsWorkerHealthDto;
}

export async function triggerNewsCronSync(payload?: {
  sourceId?: string;
  maxItemsPerSource?: number;
  force?: boolean;
}): Promise<CronSyncSummary> {
  const res = await fetch("/api/news/cron", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể chạy đồng bộ RSS.");
    throw new Error(err.error);
  }
  return (await res.json()) as CronSyncSummary;
}

export async function resummarizeNewsItem(
  id: string,
  preset?: SummarizePreset
): Promise<{ mode: "summarize" | "reingest"; item: NewsItemDto; jobId: string }> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}/resummarize`, {
    method: "POST",
    ...(preset
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preset }),
        }
      : {}),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể tóm tắt lại bài tin.");
    throw new Error(err.error);
  }
  return (await res.json()) as { mode: "summarize" | "reingest"; item: NewsItemDto; jobId: string };
}

export async function runNewsAnalysisPass(
  id: string,
  payload: AnalyzeNewsItemRequest
): Promise<{ mode: "summarize" | "reingest"; item: NewsItemDto; jobId: string }> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể xếp hàng lượt phân tích tiếp theo.");
    throw new Error(err.error);
  }
  return (await res.json()) as { mode: "summarize" | "reingest"; item: NewsItemDto; jobId: string };
}

export async function activateNewsAnalysis(
  id: string,
  activeAnalysisId: string
): Promise<{ item: NewsItemDto }> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}/analyze`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ activeAnalysisId }),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể chọn phiên bản tóm tắt này làm bản chính.");
    throw new Error(err.error);
  }
  return (await res.json()) as { item: NewsItemDto };
}

export async function exportNewsSourcesOpml(): Promise<string> {
  const res = await fetch("/api/news/sources/opml", { cache: "no-store" });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể xuất file OPML.");
    throw new Error(err.error);
  }
  return res.text();
}

export async function importNewsSourcesOpml(xml: string): Promise<{
  total: number;
  imported: number;
  skipped: number;
  errors: { feedUrl: string; message: string }[];
}> {
  const res = await fetch("/api/news/sources/opml", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ xml }),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể nhập file OPML.");
    throw new Error(err.error);
  }
  return (await res.json()) as {
    total: number;
    imported: number;
    skipped: number;
    errors: { feedUrl: string; message: string }[];
  };
}

export async function askAbotAboutNewsItem(
  id: string,
  question: string
): Promise<{
  answer: string;
  relatedLessons: {
    lessonId: string;
    lessonSlug: string;
    topicSlug: string;
    topicTitle: string;
    title: string;
    section: string | null;
  }[];
  traceId: string | null;
}> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}/ask-abot`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Cbot không thể trả lời lúc này.");
    throw new Error(err.error);
  }
  return (await res.json()) as {
    answer: string;
    relatedLessons: {
      lessonId: string;
      lessonSlug: string;
      topicSlug: string;
      topicTitle: string;
      title: string;
      section: string | null;
    }[];
    traceId: string | null;
  };
}
