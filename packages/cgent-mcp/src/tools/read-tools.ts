import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CgentGatewayClient } from "../client.js";
import { htmlToMarkdown } from "../markdown.js";
import { normalizeOwnerMemoryKind } from "../types.js";

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
} as const;

const ACCEPTED_MEMORY_KINDS = [
  "profile",
  "techstack",
  "goal",
  "preference",
  "learning_note",
  "background",
  "note",
] as const;
const MEMORY_STATUS_FILTERS = ["active", "pending", "archived", "all"] as const;
const MEMORY_ORIGIN_FILTERS = ["all", "explicit", "auto"] as const;
const MEMORY_RECEIPT_POLICY =
  "Chỉ thêm 1 dòng footnote ngắn '↳ CGent Memory: <tóm tắt quy ước>' ở cuối câu trả lời khi một memory ở trên thực sự chi phối quyết định trong lượt này; im lặng ở các lượt không liên quan.";
const ACTION_SCOPES = ["all", "digest", "radar", "contradicts"] as const;
const NEWS_VIEWS = [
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
] as const;
const NEWS_INGEST_STATUSES = [
  "queued",
  "processing",
  "ready",
  "partial",
  "failed",
] as const;

// A full link, a `/p/<token>` path or the bare 32-character token; `/l/<slug>` names one Lesson of a
// Topic or Section link, and either form may end with `.md`
const PUBLICATION_LINK_RE = /(?:^|\/p\/)([A-Za-z0-9_-]{32})(?:\/l\/([^/]+?))?(?:\.md)?\/?$/;

export function parsePublicationLink(link: string): { token: string; lessonSlug?: string } | null {
  const path = link.trim().split(/[?#]/)[0];
  const match = PUBLICATION_LINK_RE.exec(path);
  return match ? { token: match[1], lessonSlug: match[2] } : null;
}

async function buildLessonPayload(
  client: CgentGatewayClient,
  idOrSlug: string,
  options: { includeProvenance?: boolean; includeRelations?: boolean }
) {
  const { includeProvenance, includeRelations } = options;
  const lesson = await client.getLesson(idOrSlug);
  const needMeta = Boolean(includeProvenance || includeRelations);
  const provData = needMeta ? await client.getLessonProvenance(lesson.id) : null;

  const payload = {
    id: lesson.id,
    slug: lesson.slug,
    title: lesson.title,
    topicSlug: lesson.roadmapSlug,
    topicTitle: lesson.roadmapTitle,
    section: lesson.section,
    status: lesson.status,
    nextReviewAt: lesson.nextReviewAt,
    markdown: htmlToMarkdown(lesson.content, {
      annotateProvenance: includeProvenance,
    }),
    ...(includeProvenance && provData ? { provenances: provData.provenances } : {}),
    ...(includeRelations && provData?.relations ? { relations: provData.relations } : {}),
  };
  return { payload, updatedAt: lesson.updatedAt };
}

export function toToolText(payload: unknown): {
  content: Array<{ type: "text"; text: string }>;
} {
  const text =
    typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
  return { content: [{ type: "text", text }] };
}

export function toToolError(error: unknown): {
  isError: true;
  content: Array<{ type: "text"; text: string }>;
} {
  const msg =
    error instanceof Error ? error.message : "Unknown CGent MCP error";
  return { isError: true, content: [{ type: "text", text: msg }] };
}

export function registerReadTools(
  server: McpServer,
  getClient: () => CgentGatewayClient
): void {
  server.registerTool(
    "cgent_get_owner_memories",
    {
      title: "Get CGent Owner Memories",
      description:
        "Read Owner Memory entries (active conventions by default, or pending Rovo suggestions / archived history) so the coding agent follows or audits the Owner's personal standards across projects.",
      inputSchema: {
        status: z
          .enum(MEMORY_STATUS_FILTERS)
          .optional()
          .default("active")
          .describe(
            "Lifecycle filter: active (default) | pending (Rovo suggestions awaiting approval) | archived | all"
          ),
        origin: z
          .enum(MEMORY_ORIGIN_FILTERS)
          .optional()
          .describe("Optional source filter: all | explicit | auto"),
        kind: z
          .enum(ACCEPTED_MEMORY_KINDS)
          .optional()
          .describe(
            "Optional memory kind filter (profile | techstack | goal | preference | learning_note)"
          ),
        topicSlug: z
          .string()
          .max(120)
          .optional()
          .describe("Optional Topic slug scope"),
        q: z.string().max(200).optional().describe("Optional substring filter"),
        touch: z
          .boolean()
          .optional()
          .describe(
            "Record MCP heartbeat (lastUsedAt + useCount); defaults to true for active reads without q, pass false on pre-write duplicate checks"
          ),
        includeExpired: z
          .boolean()
          .optional()
          .default(false)
          .describe(
            "Include active memories whose validTo timestamp has already passed"
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ status, origin, kind, topicSlug, q, touch, includeExpired }) => {
      try {
        const effectiveStatus = status ?? "active";
        const shouldTouch =
          touch ?? (effectiveStatus === "active" && !q?.trim());
        const memories = await getClient().getOwnerMemories({
          status: effectiveStatus,
          origin,
          kind: kind ? normalizeOwnerMemoryKind(kind) : undefined,
          topicSlug: topicSlug?.trim().toLowerCase() || undefined,
          q,
          touch: shouldTouch,
          includeExpired: includeExpired === true,
        });
        return toToolText({
          count: memories.length,
          memories,
          ...(effectiveStatus === "active" && memories.length > 0
            ? { receiptPolicy: MEMORY_RECEIPT_POLICY }
            : {}),
        });
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_list_topics",
    {
      title: "List CGent Topics & Outline",
      description:
        "List all Topics in CGent, or inspect one Topic's ordered Sections and Lesson outline with Lesson Status (target, learning, known).",
      inputSchema: {
        topicSlug: z
          .string()
          .max(128)
          .optional()
          .describe(
            "When set, returns ordered Sections and Lessons of that Topic"
          ),
        includeEditorialHealth: z
          .boolean()
          .optional()
          .describe(
            "When true (and topicSlug is set), include per-Lesson editorial health signals (wordCount, h2Count, oversizedParagraphs > 900 chars, orphanProvenanceCount, activeContradictions, daysSinceUpdated)"
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ topicSlug, includeEditorialHealth }) => {
      try {
        if (topicSlug?.trim()) {
          const detail = await getClient().getTopicOutline(topicSlug.trim(), {
            includeEditorialHealth,
          });
          return toToolText(detail);
        }
        const topics = await getClient().listTopics();
        return toToolText({ count: topics.length, topics });
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_search_knowledge",
    {
      title: "Search CGent Knowledge Base",
      description:
        "Search across CGent Lessons using Cbot Hybrid Retrieval (BM25 + 3072d Gemini vectors), with automatic fallback to keyword search if the Python service is cold-starting.",
      inputSchema: {
        query: z
          .string()
          .min(1)
          .max(500)
          .describe("Technical concept, pattern, or question"),
        topicSlug: z
          .string()
          .max(128)
          .optional()
          .describe("Optional Topic slug filter"),
        mode: z
          .enum(["hybrid", "keyword"])
          .optional()
          .default("hybrid")
          .describe("Retrieval mode (default hybrid)"),
        limit: z.number().int().min(1).max(15).optional().default(6),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ query, topicSlug, mode, limit }) => {
      try {
        const results = await getClient().searchKnowledge({
          query,
          topicSlug,
          mode,
          limit,
        });
        return toToolText(results);
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_get_lesson",
    {
      title: "Read CGent Lesson Markdown",
      description:
        "Read the full body of a CGent Lesson (converted to clean Markdown) by id or slug, optionally including Provenance sources and prerequisite/contradicts relations.",
      inputSchema: {
        idOrSlug: z.string().min(1).max(200).describe("Lesson ID or slug"),
        includeProvenance: z.boolean().optional().default(false),
        includeRelations: z.boolean().optional().default(true),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ idOrSlug, includeProvenance, includeRelations }) => {
      try {
        const { payload } = await buildLessonPayload(getClient(), idOrSlug.trim(), {
          includeProvenance,
          includeRelations,
        });
        return toToolText(payload);
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_get_action_queue",
    {
      title: "Get CGent Actionable Queue",
      description:
        "Pull actionable items from CGent (/digest FSRS due reviews, target/learning lessons, contradicts warnings, and GitHub Techstack /radar gaps) into the IDE.",
      inputSchema: {
        scope: z.enum(ACTION_SCOPES).optional().default("all"),
        topicSlug: z.string().max(128).optional(),
        limit: z.number().int().min(1).max(30).optional().default(15),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ scope, topicSlug, limit }) => {
      try {
        const queue = await getClient().getActionQueue({
          scope,
          topicSlug,
          limit,
        });
        return toToolText(queue);
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_list_news",
    {
      title: "Browse CGent News Inbox & Item Detail",
      description:
        "List compact items from the Owner's CGent /news inbox (filtering by view, ingestStatus, tag, or search query), or inspect full takeaways and summary of one NewsItem when newsItemId is provided.",
      inputSchema: {
        newsItemId: z
          .string()
          .max(128)
          .optional()
          .describe(
            "When set, returns full tldr, takeaways, tags, and linkedLessons of that NewsItem"
          ),
        view: z
          .enum(NEWS_VIEWS)
          .optional()
          .default("inbox")
          .describe(
            "Feed view filter: inbox (default) | saved | staged (pushed from Mobile/Web to IDE queue) | savedArchived | unread | queue | all | dismissed"
          ),
        includeRawText: z
          .boolean()
          .optional()
          .default(false)
          .describe(
            "When newsItemId is set, include rawText and rawTextSource. A feed excerpt or truncated snapshot may be incomplete. Verify against the original before writing."
          ),
        maxRawChars: z
          .number()
          .int()
          .min(500)
          .max(24_000)
          .optional()
          .default(12_000)
          .describe(
            "Optional max character cap when includeRawText=true (500..24000, default 12000)"
          ),
        agentState: z.enum(["unprocessed","failed","agent_processed"]).optional().describe("Active cron items. Use view=all to include saved items."),
        cursor: z.string().min(1).max(64).optional(),
        ingestStatus: z
          .enum(NEWS_INGEST_STATUSES)
          .optional()
          .describe("Optional ingestStatus filter (e.g. ready)"),
        tag: z
          .string()
          .max(64)
          .optional()
          .describe("Optional lowercase tag filter"),
        q: z.string().max(200).optional().describe("Optional keyword filter"),
        limit: z.number().int().min(1).max(50).optional().default(15),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ newsItemId, view, includeRawText, maxRawChars, ingestStatus, agentState, cursor, tag, q, limit }) => {
      try {
        const client = getClient();
        if (newsItemId?.trim()) {
          const item = await client.getNewsItem(
            newsItemId.trim(),
            includeRawText
              ? { includeRawText: true, maxRawChars: maxRawChars ?? 12_000 }
              : undefined
          );
          return toToolText({ item });
        }
        const feed = await client.listNewsFeed({
          view: view ?? "inbox",
          ingestStatus,
          agentState,
          cursor,
          tag: tag?.trim().toLowerCase() || undefined,
          q: q?.trim() || undefined,
          limit: limit ?? 15,
        });
        return toToolText(feed);
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_read_publication",
    {
      title: "Read a CGent Publication Link",
      description:
        "Read the Owner's own /p/<token> link without a browser. Returns targetType, targetId and the original News Item or Lesson, ready for the write tools. A Topic or Section link returns its Lessons (id, slug, title); read one with cgent_get_lesson.",
      inputSchema: {
        link: z.string().min(1).max(500).describe("Full link, /p/<token> path, or token"),
        includeRawText: z
          .boolean()
          .optional()
          .default(false)
          .describe("News Item only: include rawText and rawTextSource"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ link, includeRawText }) => {
      try {
        const parsed = parsePublicationLink(link);
        if (!parsed) throw new Error("Không phải link Publication dạng /p/<token>.");
        const client = getClient();
        const target = await client.resolvePublication(parsed.token, parsed.lessonSlug);
        if (target.type === "topic" || target.type === "section") {
          const { type, id, ...outline } = target;
          return toToolText({ targetType: type, targetId: id, ...outline });
        }
        if (target.type === "lesson") {
          const { payload, updatedAt } = await buildLessonPayload(client, target.id, {
            includeRelations: true,
          });
          return toToolText({
            targetType: target.type,
            targetId: target.id,
            updatedAt,
            lesson: payload,
          });
        }
        const item = await client.getNewsItem(
          target.id,
          includeRawText ? { includeRawText: true, maxRawChars: 12_000 } : undefined
        );
        return toToolText({
          targetType: target.type,
          targetId: target.id,
          updatedAt: item.updatedAt,
          item,
        });
      } catch (error) {
        return toToolError(error);
      }
    }
  );
}
