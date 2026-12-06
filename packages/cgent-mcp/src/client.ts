import type { CgentMcpConfig } from "./config.js";
import type {
  ActionQueueScope,
  GlobalSearchResponseDto,
  LessonDetailDto,
  LessonProvenanceResponseDto,
  LessonStatus,
  McpActionQueueResponseDto,
  McpRetrieveResponseDto,
  OwnerMemoryDto,
  OwnerMemoryKind,
  RoadmapDetailResponseDto,
  RoadmapSignalsResponseDto,
  RoadmapSummaryDto,
} from "./types.js";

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

function isTransientUpstreamFailure(error: unknown): boolean {
  if (error instanceof CgentApiError) {
    return error.status === 502 || error.status === 503 || error.status === 504;
  }
  return error instanceof Error;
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
      signal: AbortSignal.timeout(this.config.timeoutMs),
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
    kind?: OwnerMemoryKind;
    topicSlug?: string;
    q?: string;
  }): Promise<OwnerMemoryDto[]> {
    const res = await this.requestJson<{ memories?: OwnerMemoryDto[] }>(
      "/api/v1/memories",
      {
        params: {
          status: "active",
          kind: params.kind,
          topic: params.topicSlug,
          q: params.q,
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

  async getTopicOutline(slug: string): Promise<RoadmapDetailResponseDto> {
    return this.requestJson<RoadmapDetailResponseDto>(
      `/api/v1/roadmaps/${encodeURIComponent(slug)}`,
      { params: { mode: "outline" } }
    );
  }

  async getLesson(idOrSlug: string): Promise<LessonDetailDto> {
    const res = await this.requestJson<{ item: LessonDetailDto }>(
      `/api/v1/roadmaps/items/${encodeURIComponent(idOrSlug)}`
    );
    return res.item;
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
    const res = await this.requestJson<GlobalSearchResponseDto>(
      "/api/v1/search",
      {
        params: {
          q: query,
          scope: "lessons",
          limit: topicSlug ? Math.min(30, limit * 3) : limit,
        },
      }
    );
    const rawHits = res.lessons ?? [];
    const normalizedTopic = topicSlug?.trim().toLowerCase();
    const filtered = normalizedTopic
      ? rawHits.filter((h) => h.roadmapSlug.toLowerCase() === normalizedTopic)
      : rawHits;

    return {
      index_ready: false,
      fallback_used: "keyword",
      items: filtered.slice(0, limit).map((hit, idx) => ({
        doc_type: "item" as const,
        lesson_id: hit.id,
        lesson_slug: hit.slug,
        topic_slug: hit.roadmapSlug,
        topic_title: hit.roadmapTitle,
        section: hit.section,
        title: hit.title,
        href: `/${hit.roadmapSlug}/${hit.slug}`,
        score: Number((1 / (idx + 1)).toFixed(4)),
        passages: hit.snippet
          ? [{ heading: null, anchor: null, text: hit.snippet }]
          : [],
      })),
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
      const signals = await this.requestJson<RoadmapSignalsResponseDto>(
        "/api/v1/roadmaps/signals",
        { params: { topicSlug: params.topicSlug, limit } }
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
        degraded_signals_only: true,
      };
    }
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
      section?: string;
      status?: LessonStatus;
    }
  ): Promise<{ item: { id: string; slug: string; status: LessonStatus } }> {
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

  async saveOwnerMemory(payload: {
    content: string;
    kind: OwnerMemoryKind;
    scopeTopicSlug?: string;
  }): Promise<{ memory: OwnerMemoryDto }> {
    return this.requestJson("/api/v1/memories", {
      method: "POST",
      body: {
        content: payload.content,
        kind: payload.kind,
        scopeTopicSlug: payload.scopeTopicSlug ?? null,
        source: "explicit",
      },
    });
  }

  async captureNewsUrl(payload: {
    url: string;
    personalNote?: string;
    tags?: string[];
  }): Promise<{ status: string; itemId?: string; jobId?: string }> {
    return this.requestJson("/api/ingest", {
      method: "POST",
      body: payload,
    });
  }
}
