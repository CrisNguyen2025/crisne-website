import type { CgentMcpConfig } from "./config.js";
import type {
  ActionQueueScope,
  CompactNewsItemDto,
  DraftLessonApiResponseDto,
  DraftLessonRequestDto,
  FsrsReviewOutcome,
  GlobalSearchResponseDto,
  KnowledgeRelationStatus,
  KnowledgeRelationType,
  LessonDetailDto,
  LessonProvenanceResponseDto,
  LessonStatus,
  MatchBatchResponseDto,
  McpActionLessonDto,
  McpActionQueueResponseDto,
  McpRetrieveResponseDto,
  NewsDetailDto,
  NewsFeedView,
  NewsIdeStageDto,
  NewsIngestStatus,
  NewsTriageAction,
  OwnerMemoryDto,
  OwnerMemoryKind,
  OwnerMemoryOriginFilter,
  OwnerMemoryStatus,
  OwnerMemoryStatusFilter,
  OwnerMemoryTtlPreset,
  ProcessBatchInputDto,
  ProcessBatchResponseDto,
  RawNewsItemDto,
  RoadmapDetailResponseDto,
  RoadmapSectionRecordDto,
  RoadmapSignalsResponseDto,
  RoadmapSummaryDto,
} from "./types.js";

export type PublicationTargetDto =
  | { type: "news_item" | "lesson"; id: string }
  | {
      type: "topic" | "section";
      id: string;
      title: string;
      description: string | null;
      topicTitle: string | null;
      lessons: { id: string; slug: string; title: string; section: string | null }[];
    };

export class CgentApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "CgentApiError";
    this.status = status;
  }
}

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

// Agent-Authored capture needs both fields, or the worker would see a half summary (ADR-0035)
function normalizeAgentSummary(
  tldr: string | undefined,
  takeaways: string[] | undefined
): { tldr: string; takeaways: string[] } | null {
  const trimmedTldr = tldr?.trim() ?? "";
  const trimmedTakeaways = (takeaways ?? [])
    .map((takeaway) => takeaway.trim())
    .filter(Boolean);
  if (!trimmedTldr && trimmedTakeaways.length === 0) return null;
  if (!trimmedTldr || trimmedTakeaways.length === 0) {
    throw new CgentApiError(
      400,
      "tldr và takeaways phải gửi cùng nhau (Agent-Authored capture, ADR-0035)."
    );
  }
  return { tldr: trimmedTldr, takeaways: trimmedTakeaways };
}

function isTransientUpstreamFailure(error: unknown): boolean {
  if (error instanceof CgentApiError) {
    return (
      error.status === 404 ||
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504
    );
  }
  return error instanceof Error;
}

function extractIdeStage(
  summaryMeta: Record<string, unknown> | null | undefined
): NewsIdeStageDto | null {
  if (!summaryMeta || typeof summaryMeta !== "object") return null;
  const candidate = summaryMeta.ideStage;
  if (!candidate || typeof candidate !== "object") return null;
  const obj = candidate as Record<string, unknown>;
  if (typeof obj.stagedAt !== "string" || !obj.stagedAt.trim()) return null;
  return obj as unknown as NewsIdeStageDto;
}

function toCompactNewsItem(raw: RawNewsItemDto): CompactNewsItemDto {
  const ideStage = extractIdeStage(raw.summaryMeta);
  return {
    id: raw.id,
    updatedAt: raw.updatedAt,
    title: raw.title,
    sourceUrl: raw.sourceUrl,
    domain: raw.domain,
    platform: raw.platform,
    origin: raw.origin,
    ingestStatus: raw.ingestStatus,
    reviewStatus: raw.reviewStatus,
    readState: raw.readState,
    isSaved: raw.isSaved,
    tldr: raw.tldr ?? null,
    tags: raw.tags ?? [],
    personalNote: raw.personalNote ?? null,
    compactSummary: raw.compactSummary ?? null,
    ...(ideStage ? { ideStage } : {}),
    linkedLessons: raw.linkedLessons ?? [],
    publishedAt: raw.publishedAt ?? null,
    createdAt: raw.createdAt,
  };
}

function toNewsDetail(raw: RawNewsItemDto): NewsDetailDto {
  return {
    ...toCompactNewsItem(raw),
    canonicalUrl: raw.canonicalUrl,
    author: raw.author ?? null,
    takeaways: raw.takeaways ?? [],
    summaryMeta: raw.summaryMeta ?? null,
    extractionMethod: raw.extractionMethod ?? null,
    extractionError: raw.extractionError ?? null,
    archivedAt: raw.archivedAt ?? null,
    updatedAt: raw.updatedAt,
  };
}

export class CgentGatewayClient {
  private readonly config: CgentMcpConfig;
  private readonly fetchImpl: FetchLike;

  constructor(config: CgentMcpConfig, fetchImpl: FetchLike = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  private async requestJson<T>(
    path: string,
    init?: {
      method?: string;
      body?: unknown;
      params?: Record<string, string | number | undefined>;
      timeoutMs?: number;
    }
  ): Promise<T> {
    const url = new URL(`${this.config.baseUrl}${path}`);
    if (init?.params) {
      for (const [key, value] of Object.entries(init.params)) {
        if (value !== undefined && String(value).trim() !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      "x-admin-key": this.config.adminApiKey,
      Accept: "application/json",
    };
    if (init?.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const response = await this.fetchImpl(url.toString(), {
      method: init?.method ?? "GET",
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init?.timeoutMs ?? this.config.timeoutMs),
    });

    const contentType = response.headers.get("content-type") ?? "";
    const parsedBody = contentType.includes("application/json")
      ? ((await response.json()) as Record<string, unknown>)
      : null;

    if (!response.ok) {
      if (response.status === 401) {
        throw new CgentApiError(
          401,
          `Xác thực thất bại (HTTP 401): CGENT_ADMIN_API_KEY không khớp với ADMIN_API_KEY trên ${this.config.baseUrl}.`
        );
      }
      const apiMsg =
        (parsedBody &&
          typeof parsedBody.error === "string" &&
          parsedBody.error) ||
        `CGent API returned HTTP ${response.status}`;
      throw new CgentApiError(response.status, apiMsg);
    }

    return (parsedBody ?? ({} as Record<string, unknown>)) as T;
  }

  async getOwnerMemories(params: {
    status?: OwnerMemoryStatusFilter;
    origin?: OwnerMemoryOriginFilter;
    kind?: OwnerMemoryKind;
    topicSlug?: string;
    q?: string;
    touch?: boolean;
    includeExpired?: boolean;
  }): Promise<OwnerMemoryDto[]> {
    const res = await this.requestJson<{ memories?: OwnerMemoryDto[] }>(
      "/api/v1/memories",
      {
        params: {
          status: params.status ?? "active",
          origin: params.origin,
          kind: params.kind,
          topic: params.topicSlug,
          q: params.q,
          touch: params.touch ? "1" : undefined,
          includeExpired: params.includeExpired ? "1" : undefined,
        },
      }
    );
    return res.memories ?? [];
  }

  async listTopics(): Promise<RoadmapSummaryDto[]> {
    const res = await this.requestJson<{ roadmaps?: RoadmapSummaryDto[] }>(
      "/api/v1/roadmaps"
    );
    return res.roadmaps ?? [];
  }

  async getTopicOutline(
    slug: string,
    options?: { includeEditorialHealth?: boolean }
  ): Promise<RoadmapDetailResponseDto> {
    return this.requestJson<RoadmapDetailResponseDto>(
      `/api/v1/roadmaps/${encodeURIComponent(slug)}`,
      {
        params: {
          mode: "outline",
          ...(options?.includeEditorialHealth
            ? { includeEditorialHealth: "true" }
            : {}),
        },
      }
    );
  }

  async getLesson(
    idOrSlug: string,
    topicSlug?: string
  ): Promise<LessonDetailDto> {
    try {
      const res = await this.requestJson<{ item: LessonDetailDto }>(
        `/api/v1/roadmaps/items/${encodeURIComponent(idOrSlug)}`
      );
      return res.item;
    } catch (error) {
      if (!(error instanceof CgentApiError) || error.status !== 405) {
        throw error;
      }
      return this.findLessonFromRoadmaps(idOrSlug, topicSlug);
    }
  }

  private async findLessonFromRoadmaps(
    idOrSlug: string,
    topicSlug?: string
  ): Promise<LessonDetailDto> {
    const candidateSlugs = topicSlug?.trim()
      ? [topicSlug.trim()]
      : (await this.listTopics()).map((t) => t.slug);

    for (const slug of candidateSlugs) {
      const detail = await this.requestJson<RoadmapDetailResponseDto>(
        `/api/v1/roadmaps/${encodeURIComponent(slug)}`
      );
      const match = detail.items.find(
        (it) => it.id === idOrSlug || it.slug === idOrSlug
      );
      if (match) {
        return {
          id: match.id,
          slug: match.slug,
          title: match.title,
          description: match.description,
          section: match.section,
          order: match.order,
          content: match.content ?? null,
          status: match.status ?? "target",
          statusUpdatedAt: match.statusUpdatedAt ?? null,
          reviewIntervalDays: match.reviewIntervalDays ?? null,
          nextReviewAt: match.nextReviewAt ?? null,
          easeScore: match.easeScore ?? null,
          roadmapSlug: detail.roadmap.slug,
          roadmapTitle: detail.roadmap.title,
          createdAt: match.createdAt ?? "",
          updatedAt: match.updatedAt ?? "",
        };
      }
    }
    throw new CgentApiError(404, `Không tìm thấy Lesson "${idOrSlug}".`);
  }

  async resolvePublication(
    token: string,
    lessonSlug?: string
  ): Promise<PublicationTargetDto> {
    const query = lessonSlug ? `?lesson=${encodeURIComponent(lessonSlug)}` : "";
    return this.requestJson(`/api/v1/publications/${encodeURIComponent(token)}${query}`);
  }

  async getLessonProvenance(
    lessonId: string
  ): Promise<LessonProvenanceResponseDto> {
    return this.requestJson<LessonProvenanceResponseDto>(
      `/api/v1/roadmaps/items/${encodeURIComponent(lessonId)}/provenance`
    );
  }

  private async keywordSearchFallback(
    query: string,
    topicSlug: string | undefined,
    limit: number
  ): Promise<McpRetrieveResponseDto> {
    const searchLimit = topicSlug
      ? Math.min(20, Math.max(limit * 2, 12))
      : Math.min(20, limit);
    const res = await this.requestJson<GlobalSearchResponseDto>(
      "/api/v1/search",
      {
        params: {
          q: query,
          scope: "lessons",
          limit: searchLimit,
        },
      }
    );
    const rawHits = res.lessons ?? [];
    const normalizedTopic = topicSlug?.trim().toLowerCase();
    const filtered = normalizedTopic
      ? rawHits.filter((h) => {
          const slug = (h.topicSlug ?? h.roadmapSlug ?? "").toLowerCase();
          return slug === normalizedTopic;
        })
      : rawHits;

    return {
      index_ready: false,
      fallback_used: "keyword",
      items: filtered.slice(0, limit).map((hit, idx) => {
        const resolvedTopicSlug = hit.topicSlug ?? hit.roadmapSlug ?? "";
        const resolvedTopicTitle = hit.topicTitle ?? hit.roadmapTitle ?? "";
        const snippetText =
          typeof hit.snippet === "string"
            ? hit.snippet
            : (hit.snippet?.text ?? "");
        return {
          doc_type: "item" as const,
          lesson_id: hit.id,
          lesson_slug: hit.slug,
          topic_slug: resolvedTopicSlug,
          topic_title: resolvedTopicTitle,
          section: hit.section,
          title: hit.title,
          href: hit.href ?? `/${resolvedTopicSlug}/${hit.slug}`,
          score: Number((1 / (idx + 1)).toFixed(4)),
          passages: snippetText
            ? [
                {
                  heading: hit.matchedHeading ?? null,
                  anchor: null,
                  text: snippetText,
                },
              ]
            : [],
        };
      }),
    };
  }

  async searchKnowledge(params: {
    query: string;
    topicSlug?: string;
    mode?: "hybrid" | "keyword";
    limit?: number;
  }): Promise<McpRetrieveResponseDto> {
    const limit = params.limit ?? 6;
    if (params.mode === "keyword") {
      return this.keywordSearchFallback(params.query, params.topicSlug, limit);
    }

    try {
      return await this.requestJson<McpRetrieveResponseDto>(
        "/api/roadmap-assistant/mcp/retrieve",
        {
          method: "POST",
          body: {
            query: params.query,
            topic_slug: params.topicSlug,
            limit,
          },
        }
      );
    } catch (error) {
      if (!isTransientUpstreamFailure(error)) {
        throw error;
      }
      return this.keywordSearchFallback(params.query, params.topicSlug, limit);
    }
  }

  async getActionQueue(params: {
    scope?: ActionQueueScope;
    topicSlug?: string;
    limit?: number;
  }): Promise<McpActionQueueResponseDto> {
    const scope = params.scope ?? "all";
    const limit = params.limit ?? 15;
    try {
      return await this.requestJson<McpActionQueueResponseDto>(
        "/api/roadmap-assistant/mcp/action-queue",
        {
          method: "POST",
          body: {
            scope,
            topic_slug: params.topicSlug,
            limit,
          },
        }
      );
    } catch (error) {
      if (!isTransientUpstreamFailure(error)) {
        throw error;
      }
      return this.fallbackActionQueue(scope, params.topicSlug, limit);
    }
  }

  private async fallbackActionQueue(
    scope: ActionQueueScope,
    topicSlug: string | undefined,
    limit: number
  ): Promise<McpActionQueueResponseDto> {
    try {
      const signals = await this.requestJson<RoadmapSignalsResponseDto>(
        "/api/v1/roadmaps/signals",
        { params: { topicSlug, limit } }
      );
      return {
        scope,
        due_reviews: [],
        stale_learning: [],
        next_targets: [],
        contradicts: signals.contradicts.map((row) => ({
          lesson_id: row.lessonId,
          lesson_slug: row.lessonSlug,
          title: row.title,
          roadmap_slug: row.roadmapSlug,
          roadmap_title: row.roadmapTitle,
          related_lesson_id: row.relatedLessonId,
          related_lesson_slug: row.relatedLessonSlug,
          related_title: row.relatedTitle,
          status: row.status,
          note: row.note,
        })),
        radar: null,
        pending_news_count: signals.pendingNewsCount,
        ...(typeof signals.stagedNewsCount === "number"
          ? { staged_news_count: signals.stagedNewsCount }
          : {}),
        degraded_signals_only: true,
      };
    } catch (signalsErr) {
      if (!(signalsErr instanceof CgentApiError) || signalsErr.status !== 404) {
        throw signalsErr;
      }
      return this.outlineActionQueueFallback(scope, topicSlug, limit);
    }
  }

  private async outlineActionQueueFallback(
    scope: ActionQueueScope,
    topicSlug: string | undefined,
    limit: number
  ): Promise<McpActionQueueResponseDto> {
    const candidateSlugs = topicSlug?.trim()
      ? [topicSlug.trim()]
      : (await this.listTopics()).map((t) => t.slug);
    const staleLearning: McpActionLessonDto[] = [];
    const nextTargets: McpActionLessonDto[] = [];

    for (const slug of candidateSlugs) {
      const outline = await this.getTopicOutline(slug);
      for (const item of outline.items) {
        const mapped: McpActionLessonDto = {
          lesson_id: item.id,
          lesson_slug: item.slug,
          topic_slug: outline.roadmap.slug,
          topic_title: outline.roadmap.title,
          section: item.section,
          title: item.title,
          status: item.status ?? "target",
          next_review_at: item.nextReviewAt ?? null,
          review_interval_days: item.reviewIntervalDays ?? null,
          status_updated_at: item.statusUpdatedAt ?? null,
        };
        if (item.status === "learning" && staleLearning.length < limit) {
          staleLearning.push(mapped);
        } else if (
          (!item.status || item.status === "target") &&
          nextTargets.length < limit
        ) {
          nextTargets.push(mapped);
        }
      }
    }

    return {
      scope,
      due_reviews: [],
      stale_learning: staleLearning,
      next_targets: nextTargets,
      contradicts: [],
      radar: null,
      pending_news_count: 0,
      degraded_signals_only: true,
    };
  }

  async createTopic(payload: {
    title: string;
    description?: string | null;
  }): Promise<{
    roadmap: {
      id: string;
      slug: string;
      title: string;
      description: string | null;
    };
  }> {
    return this.requestJson("/api/v1/roadmaps", {
      method: "POST",
      body: payload,
    });
  }

  async updateTopic(
    topicSlug: string,
    payload: {
      title?: string;
      description?: string;
      isLocked?: boolean;
    }
  ): Promise<{
    roadmap: {
      id: string;
      slug: string;
      title: string;
      description: string | null;
      isLocked: boolean;
    };
  }> {
    return this.requestJson(
      `/api/v1/roadmaps/${encodeURIComponent(topicSlug)}`,
      {
        method: "PATCH",
        body: payload,
      }
    );
  }

  async deleteTopic(topicSlug: string): Promise<{
    success: boolean;
    deletedSlug: string;
    deletedTitle: string;
  }> {
    return this.requestJson(
      `/api/v1/roadmaps/${encodeURIComponent(topicSlug)}`,
      {
        method: "DELETE",
      }
    );
  }

  async listSections(topicSlug: string): Promise<{
    sections: string[];
    sectionRecords: RoadmapSectionRecordDto[];
  }> {
    return this.requestJson(
      `/api/v1/roadmaps/${encodeURIComponent(topicSlug)}/sections`
    );
  }

  async createSection(
    topicSlug: string,
    payload: { title: string; description?: string | null }
  ): Promise<{ section: RoadmapSectionRecordDto }> {
    return this.requestJson(
      `/api/v1/roadmaps/${encodeURIComponent(topicSlug)}/sections`,
      {
        method: "POST",
        body: payload,
      }
    );
  }

  async renameSection(
    topicSlug: string,
    payload: { from: string; to: string }
  ): Promise<{ success: boolean; renamed: number; section: string }> {
    return this.requestJson(
      `/api/v1/roadmaps/${encodeURIComponent(topicSlug)}/sections`,
      {
        method: "PATCH",
        body: payload,
      }
    );
  }

  async dissolveSection(
    topicSlug: string,
    section: string
  ): Promise<{ success: boolean; dissolved: number }> {
    return this.requestJson(
      `/api/v1/roadmaps/${encodeURIComponent(topicSlug)}/sections`,
      {
        method: "DELETE",
        params: { section },
      }
    );
  }

  async reorderSections(
    topicSlug: string,
    orderedSectionIds: string[]
  ): Promise<{ success: boolean; reordered: number }> {
    return this.requestJson(
      `/api/v1/roadmaps/${encodeURIComponent(topicSlug)}/sections`,
      {
        method: "PUT",
        body: { orderedSectionIds },
      }
    );
  }

  async reorderLessons(
    orderedItemIds: string[]
  ): Promise<{ success: boolean }> {
    return this.requestJson("/api/v1/roadmaps/items/reorder", {
      method: "POST",
      body: { orderedItemIds },
    });
  }

  async createLesson(payload: {
    roadmapSlug: string;
    title: string;
    section?: string;
    description?: string;
    content?: string;
    status?: LessonStatus;
  }): Promise<{
    item: { id: string; slug: string; title: string; roadmapSlug: string };
  }> {
    return this.requestJson("/api/v1/roadmaps/items", {
      method: "POST",
      body: payload,
    });
  }

  async updateLessonMetadata(
    lessonId: string,
    payload: {
      title?: string;
      description?: string;
      section?: string | null;
      roadmapSlug?: string;
      status?: LessonStatus;
      markReviewed?: boolean;
      reviewOutcome?: FsrsReviewOutcome;
    }
  ): Promise<{
    item: {
      id: string;
      slug: string;
      status: LessonStatus;
      reviewIntervalDays?: number | null;
      nextReviewAt?: string | null;
      easeScore?: number | null;
    };
  }> {
    return this.requestJson(
      `/api/v1/roadmaps/items/${encodeURIComponent(lessonId)}`,
      {
        method: "PATCH",
        body: payload,
      }
    );
  }

  async updateLessonContent(
    lessonId: string,
    content: string
  ): Promise<{ item: { id: string } }> {
    return this.requestJson(
      `/api/v1/roadmaps/items/${encodeURIComponent(lessonId)}/content`,
      {
        method: "PATCH",
        body: { content },
      }
    );
  }

  async lessonPractice(lessonId: string, body?: unknown) {
    return this.requestJson(
      `/api/v1/roadmaps/items/${encodeURIComponent(lessonId)}/practice`,
      body ? {method:"PUT", body} : undefined
    );
  }

  async deleteLesson(lessonId: string): Promise<{ success: boolean }> {
    return this.requestJson(
      `/api/v1/roadmaps/items/${encodeURIComponent(lessonId)}`,
      {
        method: "DELETE",
      }
    );
  }

  async upsertLessonRelation(
    lessonId: string,
    payload: {
      targetLessonId: string;
      relationType: KnowledgeRelationType;
      status?: KnowledgeRelationStatus;
      note?: string;
    }
  ): Promise<{ created: boolean }> {
    return this.requestJson(
      `/api/v1/roadmaps/items/${encodeURIComponent(lessonId)}/relations`,
      {
        method: "POST",
        body: payload,
      }
    );
  }

  async updateLessonRelation(
    lessonId: string,
    payload: {
      targetLessonId: string;
      relationType: KnowledgeRelationType;
      status: KnowledgeRelationStatus;
      note?: string;
    }
  ): Promise<{ updated: boolean; status: KnowledgeRelationStatus }> {
    return this.requestJson(
      `/api/v1/roadmaps/items/${encodeURIComponent(lessonId)}/relations`,
      {
        method: "PATCH",
        body: payload,
      }
    );
  }

  async deleteLessonRelation(
    lessonId: string,
    targetLessonId: string,
    relationType?: KnowledgeRelationType
  ): Promise<{ deleted: boolean }> {
    return this.requestJson(
      `/api/v1/roadmaps/items/${encodeURIComponent(lessonId)}/relations`,
      {
        method: "DELETE",
        params: {
          targetLessonId,
          relationType,
        },
      }
    );
  }

  async saveOwnerMemory(payload: {
    content: string;
    kind: OwnerMemoryKind;
    scopeTopicSlug?: string;
    replacesMemoryId?: string;
    ttl?: OwnerMemoryTtlPreset;
    validTo?: string | null;
  }): Promise<{ memory: OwnerMemoryDto; deduplicated?: boolean }> {
    return this.requestJson("/api/v1/memories", {
      method: "POST",
      body: {
        content: payload.content,
        kind: payload.kind,
        scopeTopicSlug: payload.scopeTopicSlug ?? null,
        source: "explicit",
        ...(payload.replacesMemoryId
          ? { replacesMemoryId: payload.replacesMemoryId }
          : {}),
        ...(payload.ttl !== undefined ? { ttl: payload.ttl } : {}),
        ...(payload.validTo !== undefined ? { validTo: payload.validTo } : {}),
      },
    });
  }

  async updateOwnerMemory(
    memoryId: string,
    payload: {
      content?: string;
      kind?: OwnerMemoryKind;
      scopeTopicSlug?: string | null;
      status?: OwnerMemoryStatus;
      restoreReplacedId?: string;
      ttl?: OwnerMemoryTtlPreset;
      validTo?: string | null;
    }
  ): Promise<{ memory: OwnerMemoryDto }> {
    return this.requestJson(
      `/api/v1/memories/${encodeURIComponent(memoryId)}`,
      {
        method: "PATCH",
        body: payload,
      }
    );
  }

  async deleteOwnerMemory(memoryId: string): Promise<{ ok: boolean }> {
    return this.requestJson(
      `/api/v1/memories/${encodeURIComponent(memoryId)}`,
      {
        method: "DELETE",
      }
    );
  }

  async processAgentNews(command: import("./news-contract.js").AgentCommand) {
    return this.requestJson("/api/news/agent", { method:"POST", body:command, timeoutMs: Math.max(this.config.timeoutMs, 45000) });
  }

  async newsSources(sourceId?:string,patch?:{fetchHour?:number;fetchIntervalDays?:number;enabled?:boolean}) {
    if(!sourceId) return this.requestJson("/api/news/sources", {method:"GET"});
    return this.requestJson(`/api/news/sources/${encodeURIComponent(sourceId)}`, {method:"PATCH", body:patch});
  }

  async listNewsFeed(params: {
    agentState?: "unprocessed" | "failed" | "agent_processed";
    cursor?: string;
    view?: NewsFeedView;
    ingestStatus?: NewsIngestStatus;
    tag?: string;
    q?: string;
    limit?: number;
  }): Promise<{
    count: number;
    items: CompactNewsItemDto[];
    counts?: Record<string, number>;
    hasMore?: boolean;
  }> {
    const res = await this.requestJson<{
      items?: RawNewsItemDto[];
      counts?: Record<string, number>;
      hasMore?: boolean;
    }>("/api/news", {
      params: {
        view: params.view,
        ingestStatus: params.ingestStatus,
        agentState: params.agentState,
        cursor: params.cursor,
        tag: params.tag,
        q: params.q,
        limit: params.limit ?? 15,
      },
    });
    const items = (res.items ?? []).map(toCompactNewsItem);
    return {
      count: items.length,
      items,
      ...(res.hasMore ? {nextCursor:items.at(-1)?.id} : {}),
      ...(res.counts ? { counts: res.counts } : {}),
      ...(res.hasMore !== undefined ? { hasMore: res.hasMore } : {}),
    };
  }

  async getNewsItem(
    newsItemId: string,
    options?: { includeRawText?: boolean; maxRawChars?: number }
  ): Promise<NewsDetailDto> {
    const includeRawText = Boolean(options?.includeRawText);
    const res = await this.requestJson<{
      item: RawNewsItemDto;
      rawText?: string | null;
      rawTextTruncated?: boolean;
      rawTextSource?: "snapshot" | "feed" | null;
    }>(`/api/news/${encodeURIComponent(newsItemId)}`, {
      params: includeRawText
        ? {
            includeRawText: "true",
            ...(options?.maxRawChars ? { maxRawChars: options.maxRawChars } : {}),
          }
        : undefined,
    });
    const detail = toNewsDetail(res.item);
    if (!includeRawText) return detail;
    return {
      ...detail,
      rawText: res.rawText ?? null,
      rawTextTruncated: Boolean(res.rawTextTruncated),
      rawTextSource: res.rawTextSource ?? null,
    };
  }

  async bulkTriageNews(
    ids: string[],
    action: NewsTriageAction
  ): Promise<Record<string, unknown>> {
    return this.requestJson("/api/news/bulk", {
      method: "POST",
      body: { ids, action },
    });
  }

  async processNewsBatchToLesson(
    payload: ProcessBatchInputDto
  ): Promise<ProcessBatchResponseDto> {
    return this.requestJson("/api/news/process-batch", {
      method: "POST",
      body: payload,
      timeoutMs: Math.max(this.config.timeoutMs, 30_000),
    });
  }

  async matchNewsLessonsBatch(
    newsItemIds: string[]
  ): Promise<MatchBatchResponseDto> {
    return this.requestJson("/api/news/match-batch", {
      method: "POST",
      body: { newsItemIds },
      timeoutMs: Math.max(this.config.timeoutMs, 45_000),
    });
  }

  async draftNewsLessonWithCbot(
    payload: DraftLessonRequestDto
  ): Promise<DraftLessonApiResponseDto> {
    return this.requestJson("/api/news/draft-lesson", {
      method: "POST",
      body: payload,
      timeoutMs: Math.max(this.config.timeoutMs, 45_000),
    });
  }

  async captureNewsUrl(payload: {
    url: string;
    title?: string;
    personalNote?: string;
    tags?: string[];
    saveImmediately?: boolean;
    tldr?: string;
    takeaways?: string[];
  }): Promise<{
    status: string;
    itemId?: string;
    jobId?: string;
    personalNoteSaved?: boolean;
  }> {
    const agentSummary = normalizeAgentSummary(payload.tldr, payload.takeaways);
    const normalizedTags = Array.from(
      new Set(
        (payload.tags ?? [])
          .map((tag) => tag.trim().toLowerCase().slice(0, 32))
          .filter(Boolean)
      )
    ).slice(0, 5);
    const trimmedNote = payload.personalNote?.trim() || undefined;
    const trimmedTitle = payload.title?.trim() || undefined;
    const shouldSave = payload.saveImmediately ?? Boolean(trimmedNote);

    const res = await this.requestJson<{
      status: string;
      item?: { id: string; personalNote?: string | null };
      itemId?: string;
      jobId?: string;
    }>("/api/ingest", {
      method: "POST",
      body: {
        url: payload.url.trim(),
        ...(trimmedTitle ? { title: trimmedTitle } : {}),
        ...(trimmedNote ? { personalNote: trimmedNote } : {}),
        ...(normalizedTags.length > 0 ? { tags: normalizedTags } : {}),
        ...(shouldSave ? { saveImmediately: true } : {}),
        ...(agentSummary ?? {}),
      },
    });

    const itemId = res.item?.id ?? res.itemId;
    let personalNoteSaved: boolean | undefined;

    if (trimmedNote) {
      personalNoteSaved = res.item?.personalNote === trimmedNote;
      if (!personalNoteSaved && itemId) {
        await this.requestJson(`/api/news/${encodeURIComponent(itemId)}`, {
          method: "PATCH",
          body: {
            personalNote: trimmedNote,
            ...(shouldSave ? { isSaved: true } : {}),
          },
        });
        personalNoteSaved = true;
      }
    }

    return {
      status: res.status,
      ...(itemId ? { itemId } : {}),
      ...(res.jobId ? { jobId: res.jobId } : {}),
      ...(personalNoteSaved !== undefined ? { personalNoteSaved } : {}),
    };
  }
}
