import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CgentGatewayClient } from "../client.js";
import {
  extractProvenanceMarkerKeys,
  markdownToLessonHtml,
} from "../markdown.js";
import type { LessonDetailDto, LessonStatus } from "../types.js";
import { toToolError, toToolText } from "./read-tools.js";

const LESSON_STATUSES = ["target", "learning", "known"] as const;
const MEMORY_KINDS = [
  "background",
  "techstack",
  "goal",
  "preference",
  "note",
] as const;
const WRITE_MODES = ["append", "replace"] as const;

interface SaveLessonInput {
  topicSlug: string;
  title: string;
  section?: string;
  description?: string;
  contentMarkdown?: string;
  status?: LessonStatus;
  lessonId?: string;
  writeMode: "append" | "replace";
  confirmOverwrite: boolean;
}

function buildUpdatedHtml(
  existingHtml: string | null,
  renderedHtml: string,
  writeMode: "append" | "replace",
  confirmOverwrite: boolean,
  lessonTitle: string
):
  | { ok: true; html: string; preservedMarkers: number }
  | { ok: false; reason: string } {
  const current = (existingHtml ?? "").trim();
  const markerKeys = extractProvenanceMarkerKeys(current);

  if (writeMode === "replace" && current && !confirmOverwrite) {
    const provNote =
      markerKeys.length > 0
        ? ` (${markerKeys.length} câu đang gắn Provenance)`
        : "";
    return {
      ok: false,
      reason: `Từ chối ghi đè toàn bài "${lessonTitle}"${provNote}. Hãy giữ mặc định writeMode="append" để nối nội dung an toàn, hoặc truyền confirmOverwrite=true sau khi Owner xác nhận.`,
    };
  }

  if (writeMode === "append" && current) {
    return {
      ok: true,
      html: `${current}\n<hr>\n${renderedHtml}`,
      preservedMarkers: markerKeys.length,
    };
  }

  return {
    ok: true,
    html: renderedHtml,
    preservedMarkers: 0,
  };
}

async function applyMetadataPatchIfNeeded(
  client: CgentGatewayClient,
  existing: LessonDetailDto,
  input: SaveLessonInput
): Promise<void> {
  const patch: {
    title?: string;
    description?: string;
    section?: string;
    status?: LessonStatus;
  } = {};

  if (input.title.trim() && input.title.trim() !== existing.title) {
    patch.title = input.title.trim();
  }
  if (input.description !== undefined) patch.description = input.description;
  if (input.section !== undefined) patch.section = input.section;
  if (input.status !== undefined) patch.status = input.status;

  if (Object.keys(patch).length > 0) {
    await client.updateLessonMetadata(existing.id, patch);
  }
}

async function executeSaveLesson(
  client: CgentGatewayClient,
  input: SaveLessonInput
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const renderedHtml = input.contentMarkdown
    ? markdownToLessonHtml(input.contentMarkdown)
    : "";

  if (!input.lessonId?.trim()) {
    const created = await client.createLesson({
      roadmapSlug: input.topicSlug.trim(),
      title: input.title.trim(),
      section: input.section?.trim() || undefined,
      description: input.description,
      content: renderedHtml || undefined,
      status: input.status,
    });
    return toToolText({
      action: "created",
      lesson: created.item,
      href: `/${created.item.roadmapSlug}/${created.item.slug}`,
    });
  }

  const existing = await client.getLesson(input.lessonId.trim());
  let preservedMarkers = extractProvenanceMarkerKeys(existing.content).length;

  if (renderedHtml) {
    const built = buildUpdatedHtml(
      existing.content,
      renderedHtml,
      input.writeMode,
      input.confirmOverwrite,
      existing.title
    );
    if (!built.ok) {
      return toToolError(new Error(built.reason));
    }
    preservedMarkers = built.preservedMarkers;
    await client.updateLessonContent(existing.id, built.html);
  }

  await applyMetadataPatchIfNeeded(client, existing, input);
  return toToolText({
    action: "updated",
    writeMode: renderedHtml ? input.writeMode : "metadata_only",
    lessonId: existing.id,
    slug: existing.slug,
    preservedProvenanceMarkers: preservedMarkers,
    href: `/${existing.roadmapSlug}/${existing.slug}`,
  });
}

export function registerChangeTools(
  server: McpServer,
  getClient: () => CgentGatewayClient
): void {
  server.registerTool(
    "cgent_save_lesson",
    {
      title: "Create or Update CGent Lesson",
      description:
        "Save engineering findings from the IDE into a CGent Lesson. Creates a new Lesson when lessonId is omitted; appends safely to the end by default when updating an existing Lesson so Provenance markers remain intact.",
      inputSchema: {
        topicSlug: z.string().min(1).max(128).describe("Target Topic slug"),
        title: z.string().min(1).max(200).describe("Lesson title"),
        section: z
          .string()
          .max(200)
          .optional()
          .describe("Optional Section title"),
        description: z.string().max(1000).optional().describe("Short summary"),
        contentMarkdown: z
          .string()
          .max(80_000)
          .optional()
          .describe("Lesson body in Markdown"),
        status: z
          .enum(LESSON_STATUSES)
          .optional()
          .describe("Optional Lesson Status"),
        lessonId: z
          .string()
          .max(200)
          .optional()
          .describe("Existing Lesson ID or slug when updating"),
        writeMode: z
          .enum(WRITE_MODES)
          .optional()
          .default("append")
          .describe(
            "append preserves existing Provenance; replace overwrites body"
          ),
        confirmOverwrite: z
          .boolean()
          .optional()
          .default(false)
          .describe(
            "Must be true when writeMode='replace' on a non-empty Lesson"
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
      },
    },
    async (args) => {
      try {
        return await executeSaveLesson(getClient(), {
          ...args,
          writeMode: args.writeMode ?? "append",
          confirmOverwrite: args.confirmOverwrite ?? false,
        });
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_update_lesson_status",
    {
      title: "Update CGent Lesson Status",
      description:
        "Update a Lesson Status (target, learning, known) after practicing or implementing a concept in the IDE, without touching Lesson body or triggering RAG re-indexing.",
      inputSchema: {
        lessonId: z.string().min(1).max(200).describe("Lesson ID or slug"),
        status: z
          .enum(LESSON_STATUSES)
          .describe("New Lesson Status: target | learning | known"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ lessonId, status }) => {
      try {
        const client = getClient();
        const existing = await client.getLesson(lessonId.trim());
        const res = await client.updateLessonMetadata(existing.id, { status });
        return toToolText({
          lessonId: existing.id,
          slug: existing.slug,
          title: existing.title,
          previousStatus: existing.status,
          status: res.item.status,
        });
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_save_owner_memory",
    {
      title: "Save CGent Owner Memory",
      description:
        "Record an explicit Owner Memory (techstack decision, coding convention, goal, or preference) discovered in the IDE so future coding sessions follow it.",
      inputSchema: {
        content: z
          .string()
          .min(3)
          .max(500)
          .describe("Concise factual rule, preference, or techstack note"),
        kind: z.enum(MEMORY_KINDS).describe("Memory classification"),
        scopeTopicSlug: z
          .string()
          .max(128)
          .optional()
          .describe("Optional Topic slug scope"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ content, kind, scopeTopicSlug }) => {
      try {
        const saved = await getClient().saveOwnerMemory({
          content: content.trim(),
          kind,
          scopeTopicSlug: scopeTopicSlug?.trim() || undefined,
        });
        return toToolText(saved);
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_capture_news_url",
    {
      title: "Capture URL into CGent News Inbox",
      description:
        "Enqueue an external article, changelog, or documentation URL into the Owner's CGent /news inbox for background extraction, summarization, and Lesson matching.",
      inputSchema: {
        url: z
          .string()
          .url()
          .max(2048)
          .describe("Public http/https URL to capture"),
        personalNote: z
          .string()
          .max(2000)
          .optional()
          .describe("Optional Owner note"),
        tags: z
          .array(z.string().max(64))
          .max(10)
          .optional()
          .describe("Optional lowercase tags"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ url, personalNote, tags }) => {
      try {
        const queued = await getClient().captureNewsUrl({
          url,
          personalNote,
          tags,
        });
        return toToolText(queued);
      } catch (error) {
        return toToolError(error);
      }
    }
  );
}
