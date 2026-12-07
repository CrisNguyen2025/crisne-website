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
const ACTION_SCOPES = ["all", "digest", "radar", "contradicts"] as const;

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
        "Read active Owner Memory entries (techstack, preferences, architecture conventions, goals) so the coding agent follows the Owner's personal standards across projects.",
      inputSchema: {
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
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ kind, topicSlug, q }) => {
      try {
        const memories = await getClient().getOwnerMemories({
          kind: kind ? normalizeOwnerMemoryKind(kind) : undefined,
          topicSlug: topicSlug?.trim().toLowerCase() || undefined,
          q,
        });
        return toToolText({ count: memories.length, memories });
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
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ topicSlug }) => {
      try {
        if (topicSlug?.trim()) {
          const detail = await getClient().getTopicOutline(topicSlug.trim());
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
        const client = getClient();
        const lesson = await client.getLesson(idOrSlug.trim());
        const needMeta = Boolean(includeProvenance || includeRelations);
        const provData = needMeta
          ? await client.getLessonProvenance(lesson.id)
          : null;

        return toToolText({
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
          ...(includeProvenance && provData
            ? { provenances: provData.provenances }
            : {}),
          ...(includeRelations && provData?.relations
            ? { relations: provData.relations }
            : {}),
        });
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
}
