import type { EnqueueNewsResult } from "@/lib/news/ingest";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";
import {
  type ArchiveNewsBatchResponse,
  type IntegrateRequest,
  type IntegrateResponse,
  MAX_ARCHIVE_BATCH_IDS,
  MAX_BATCH_SOURCES,
  MAX_COMPACT_SUMMARY_LENGTH,
  MAX_MATCH_BATCH_IDS,
  MAX_STATEMENTS_PER_BATCH,
  type ProcessBatchRequest,
  type ProcessBatchResponse,
} from "@/lib/provenance/schemas";
import type {
  CreateNewsSourceRequest,
  CronSyncSummary,
  MarkReadRequest,
  NewsFeedQueryParams,
  NewsFeedResponseDto,
  NewsItemDto,
  NewsOrigin,
  NewsSourceDto,
  NewsSourceScanDto,
  NewsSourcePreviewCandidateDto,
  NewsSourcePreviewDto,
  NewsWorkerHealthDto,
  UpdateNewsItemRequest,
  UpdateNewsSourceRequest,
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
      ? `Tối đa ${issue.maximum ?? MAX_MATCH_BATCH_IDS} bài mỗi lần đối chiếu Abot.`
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
  if (params.readState) qs.set("readState", params.readState);
  if (params.q) qs.set("q", params.q);
  if (params.sort) qs.set("sort", params.sort);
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

export async function fetchNewsList(limit = 50): Promise<NewsFeedResponseDto> {
  return fetchNewsFeed({ limit });
}

export async function ingestNewsUrl(payload: {
  url: string;
  origin?: NewsOrigin;
  forceDeep?: boolean;
}): Promise<EnqueueNewsResult> {
  const res = await fetch("/api/ingest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: payload.url,
      origin: payload.origin ?? "manual",
      forceDeep: payload.forceDeep ?? false,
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

export type AddToLessonResult =
  | ({ kind: "created" } & IntegrateResponse)
  | { kind: "duplicate"; existing: { id: string; title: string } }
  | { kind: "already_integrated" }
  | { kind: "error"; message: string };

/** Put the chosen statements of a News Item into a new or existing Lesson, with Provenance (ADR-0017). */
export async function addNewsItemToLesson(id: string, payload: IntegrateRequest): Promise<AddToLessonResult> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}/integrate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.status === 201) {
    return { kind: "created", ...((await res.json()) as IntegrateResponse) };
  }
  if (res.status === 409) {
    const data = (await res.json().catch(() => ({}))) as {
      code?: string;
      error?: string;
      existing?: { id: string; title: string };
    };
    if (data.code === "DUPLICATE" && data.existing) return { kind: "duplicate", existing: data.existing };
    if (data.code === "ALREADY_INTEGRATED") return { kind: "already_integrated" };
    return { kind: "error", message: data.error || "Bài tin chưa sẵn sàng để đưa vào Lesson." };
  }
  const err = await parseErrorMessage(res, "Không thể đưa bài tin vào Lesson.");
  return { kind: "error", message: err.error };
}

export async function matchNewsItemLessons(id: string): Promise<MatchLessonsResponseDto> {
  const res = await fetch(`/api/news/${encodeURIComponent(id)}/match-lessons`, {
    method: "POST",
  });
  if (!res.ok) {
    const err = await parseErrorMessage(res, "Không thể lấy gợi ý Lesson từ Abot.");
    throw new Error(err.error);
  }
  return (await res.json()) as MatchLessonsResponseDto;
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
      const err = await parseErrorMessage(res, "Không thể lấy gợi ý nhóm từ Abot.");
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

export async function fetchNewsWorkerHealth(): Promise<NewsWorkerHealthDto> {
  const res = await fetch("/api/news/worker-health", { cache: "no-store" });
  if (!res.ok) {
    return { configured: true, status: "offline" };
  }
  return (await res.json()) as NewsWorkerHealthDto;
}

export async function triggerNewsCronSync(payload?: {
  sourceId?: string;
  maxItemsPerSource?: number;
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
