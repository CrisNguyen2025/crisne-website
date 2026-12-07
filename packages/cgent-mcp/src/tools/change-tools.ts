import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CgentGatewayClient } from "../client.js";
import {
  appendOrMergeLessonHtml,
  extractProvenanceMarkerKeys,
  markdownToLessonHtml,
} from "../markdown.js";
import {
  type FsrsReviewOutcome,
  type LessonDetailDto,
  type LessonStatus,
  normalizeOwnerMemoryKind,
} from "../types.js";
import { toToolError, toToolText } from "./read-tools.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOPIC_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_MEMORY_CHARS = 300;

const LESSON_STATUSES = ["target", "learning", "known"] as const;
const FSRS_OUTCOMES = ["again", "hard", "good", "easy"] as const;
const ACCEPTED_MEMORY_KINDS = [
  "profile",
  "techstack",
  "goal",
  "preference",
  "learning_note",
  "background",
  "note",
] as const;
const WRITE_MODES = ["append", "replace"] as const;

function resolveAppliedWriteMode(
  renderedHtml: string,
  mergedIntoH2: boolean,
  writeMode: "append" | "replace"
): "merged_h2" | "append" | "replace" | "metadata_only" {
  if (!renderedHtml) return "metadata_only";
  if (mergedIntoH2) return "merged_h2";
  return writeMode;
}

interface SaveLessonInput {
  topicSlug: string;
  title: string;
  section?: string;
  description?: string;
  contentMarkdown?: string;
  targetSectionH2?: string;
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
  lessonTitle: string,
  targetSectionH2?: string
):
  | {
      ok: true;
      html: string;
      preservedMarkers: number;
      mergedIntoH2: boolean;
    }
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
    const merged = appendOrMergeLessonHtml(
      current,
      renderedHtml,
      targetSectionH2
    );
    return {
      ok: true,
      html: merged.html,
      preservedMarkers: markerKeys.length,
      mergedIntoH2: merged.mergedIntoH2,
    };
  }

  return {
    ok: true,
    html: renderedHtml,
    preservedMarkers: 0,
    mergedIntoH2: false,
  };
}

async function applyMetadataPatchIfNeeded(
  client: CgentGatewayClient,
  existing: LessonDetailDto,
  input: SaveLessonInput
): Promise<string> {
  const patch: {
    title?: string;
    description?: string;
    section?: string | null;
    roadmapSlug?: string;
    status?: LessonStatus;
  } = {};

  const targetTopicSlug = input.topicSlug.trim();
  if (targetTopicSlug && targetTopicSlug !== existing.roadmapSlug) {
    patch.roadmapSlug = targetTopicSlug;
  }
  if (input.title.trim() && input.title.trim() !== existing.title) {
    patch.title = input.title.trim();
  }
  if (input.description !== undefined) patch.description = input.description;
  if (input.section !== undefined) {
    patch.section = input.section.trim() ? input.section.trim() : null;
  }
  if (input.status !== undefined) patch.status = input.status;

  if (Object.keys(patch).length > 0) {
    await client.updateLessonMetadata(existing.id, patch);
  }
  return patch.roadmapSlug ?? existing.roadmapSlug;
}

async function executeSaveLesson(
  client: CgentGatewayClient,
  input: SaveLessonInput
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const renderedHtml = input.contentMarkdown
    ? markdownToLessonHtml(input.contentMarkdown, {
        lessonTitle: input.title,
      })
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

  const existing = await client.getLesson(
    input.lessonId.trim(),
    input.topicSlug.trim()
  );
  let preservedMarkers = extractProvenanceMarkerKeys(existing.content).length;
  let mergedIntoH2 = false;

  if (renderedHtml) {
    const built = buildUpdatedHtml(
      existing.content,
      renderedHtml,
      input.writeMode,
      input.confirmOverwrite,
      existing.title,
      input.targetSectionH2
    );
    if (!built.ok) {
      return toToolError(new Error(built.reason));
    }
    preservedMarkers = built.preservedMarkers;
    mergedIntoH2 = built.mergedIntoH2;
    await client.updateLessonContent(existing.id, built.html);
  }

  const finalTopicSlug = await applyMetadataPatchIfNeeded(
    client,
    existing,
    input
  );
  return toToolText({
    action: "updated",
    writeMode: resolveAppliedWriteMode(
      renderedHtml,
      mergedIntoH2,
      input.writeMode
    ),
    lessonId: existing.id,
    slug: existing.slug,
    preservedProvenanceMarkers: preservedMarkers,
    href: `/${finalTopicSlug}/${existing.slug}`,
  });
}

async function executeSaveTopic(
  client: CgentGatewayClient,
  input: {
    topicSlug?: string;
    title?: string;
    description?: string;
    isLocked?: boolean;
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const targetSlug = input.topicSlug?.trim();
  const trimmedTitle = input.title?.trim();

  if (!targetSlug) {
    if (!trimmedTitle) {
      return toToolError(
        new Error(
          "Cần truyền title khi tạo Topic mới, hoặc truyền topicSlug để cập nhật Topic hiện có."
        )
      );
    }
    const created = await client.createTopic({
      title: trimmedTitle,
      description: input.description,
    });
    return toToolText({
      action: "created",
      topic: created.roadmap,
      href: `/${created.roadmap.slug}`,
    });
  }

  const patch: {
    title?: string;
    description?: string;
    isLocked?: boolean;
  } = {};
  if (trimmedTitle) patch.title = trimmedTitle;
  if (input.description !== undefined) patch.description = input.description;
  if (input.isLocked !== undefined) patch.isLocked = input.isLocked;

  if (Object.keys(patch).length === 0) {
    return toToolError(
      new Error(
        "Cần truyền ít nhất một trường (title, description, isLocked) khi cập nhật Topic."
      )
    );
  }

  const updated = await client.updateTopic(targetSlug, patch);
  return toToolText({
    action: "updated",
    topic: updated.roadmap,
    href: `/${updated.roadmap.slug}`,
  });
}

async function resolveLessonIdForDelete(
  client: CgentGatewayClient,
  idOrSlug: string,
  topicSlug?: string
): Promise<string> {
  if (UUID_PATTERN.test(idOrSlug)) {
    return idOrSlug;
  }
  const lesson = await client.getLesson(idOrSlug, topicSlug);
  return lesson.id;
}

async function executeDeleteLessons(
  client: CgentGatewayClient,
  input: {
    lessonId?: string;
    lessonIds?: string[];
    topicSlug?: string;
    confirmDelete: boolean;
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const targets = Array.from(
    new Set(
      [
        ...(input.lessonId ? [input.lessonId.trim()] : []),
        ...(input.lessonIds ?? []).map((item) => item.trim()),
      ].filter(Boolean)
    )
  );

  if (targets.length === 0) {
    return toToolError(
      new Error("Cần truyền lessonId hoặc lessonIds cần xoá.")
    );
  }

  if (!input.confirmDelete) {
    return toToolError(
      new Error(
        `Từ chối xoá ${targets.length} Lesson (${targets.join(", ")}): thao tác xoá không thể hoàn tác. Hãy truyền confirmDelete=true sau khi Owner xác nhận.`
      )
    );
  }

  const deletedLessonIds: string[] = [];
  for (const target of targets) {
    const resolvedId = await resolveLessonIdForDelete(
      client,
      target,
      input.topicSlug
    );
    await client.deleteLesson(resolvedId);
    deletedLessonIds.push(resolvedId);
  }

  return toToolText({
    action: "deleted",
    deletedCount: deletedLessonIds.length,
    deletedLessonIds,
  });
}

async function executeUpdateLessonProgress(
  client: CgentGatewayClient,
  input: {
    lessonId: string;
    topicSlug?: string;
    status?: LessonStatus;
    markReviewed?: boolean;
    reviewOutcome?: FsrsReviewOutcome;
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  if (
    input.status === undefined &&
    !input.markReviewed &&
    input.reviewOutcome === undefined
  ) {
    return toToolError(
      new Error(
        "Cần truyền ít nhất status hoặc markReviewed/reviewOutcome khi cập nhật tiến trình Lesson."
      )
    );
  }

  const existing = await client.getLesson(
    input.lessonId.trim(),
    input.topicSlug
  );
  const shouldMarkReviewed =
    input.markReviewed ?? input.reviewOutcome !== undefined;
  const res = await client.updateLessonMetadata(existing.id, {
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(shouldMarkReviewed ? { markReviewed: true } : {}),
    ...(input.reviewOutcome !== undefined
      ? { reviewOutcome: input.reviewOutcome }
      : {}),
  });

  return toToolText({
    lessonId: existing.id,
    slug: existing.slug,
    title: existing.title,
    previousStatus: existing.status,
    status: res.item.status,
    ...(res.item.nextReviewAt !== undefined
      ? {
          nextReviewAt: res.item.nextReviewAt,
          reviewIntervalDays: res.item.reviewIntervalDays,
        }
      : {}),
  });
}

async function executeSaveOwnerMemory(
  client: CgentGatewayClient,
  input: {
    content: string;
    kind: (typeof ACCEPTED_MEMORY_KINDS)[number];
    scopeTopicSlug?: string;
    replacesMemoryId?: string;
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const normalizedContent = input.content.replace(/\s+/g, " ").trim();
  if (
    normalizedContent.length < 3 ||
    normalizedContent.length > MAX_MEMORY_CHARS
  ) {
    return toToolError(
      new Error(
        `Nội dung Owner Memory phải từ 3..${MAX_MEMORY_CHARS} ký tự (hiện tại: ${normalizedContent.length}). Nếu là kiến thức chi tiết dài hơn, hãy dùng cgent_save_lesson.`
      )
    );
  }

  let normalizedScope: string | undefined;
  if (input.scopeTopicSlug?.trim()) {
    const candidate = input.scopeTopicSlug.trim().toLowerCase();
    if (candidate.length > 120 || !TOPIC_SLUG_PATTERN.test(candidate)) {
      return toToolError(
        new Error(
          `scopeTopicSlug "${input.scopeTopicSlug}" không hợp lệ (chỉ chấp nhận slug chữ thường a-z, 0-9 và dấu gạch ngang).`
        )
      );
    }
    normalizedScope = candidate;
  }

  const saved = await client.saveOwnerMemory({
    content: normalizedContent,
    kind: normalizeOwnerMemoryKind(input.kind),
    scopeTopicSlug: normalizedScope,
    replacesMemoryId: input.replacesMemoryId?.trim() || undefined,
  });
  return toToolText(saved);
}

export function registerChangeTools(
  server: McpServer,
  getClient: () => CgentGatewayClient
): void {
  server.registerTool(
    "cgent_save_topic",
    {
      title: "Create or Update CGent Topic",
      description:
        "Create a new CGent Topic when topicSlug is omitted, or rename/update an existing Topic (title, description, isLocked) when topicSlug is provided.",
      inputSchema: {
        topicSlug: z
          .string()
          .max(128)
          .optional()
          .describe(
            "Existing Topic slug to update; omit to create a new Topic"
          ),
        title: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe("Topic display title (required when creating)"),
        description: z
          .string()
          .max(1000)
          .optional()
          .describe("Optional Topic summary"),
        isLocked: z
          .boolean()
          .optional()
          .describe("Optional lock toggle when updating an existing Topic"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return await executeSaveTopic(getClient(), args);
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_delete_topic",
    {
      title: "Delete CGent Topic",
      description:
        "Permanently delete a CGent Topic and every Lesson inside it. Requires confirmDelete=true after explicit Owner confirmation.",
      inputSchema: {
        topicSlug: z
          .string()
          .min(1)
          .max(128)
          .describe("Target Topic slug to delete"),
        confirmDelete: z
          .boolean()
          .optional()
          .default(false)
          .describe("Must be true after explicit Owner confirmation"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
    },
    async ({ topicSlug, confirmDelete }) => {
      try {
        const slug = topicSlug.trim();
        if (!confirmDelete) {
          return toToolError(
            new Error(
              `Từ chối xoá Topic "${slug}": thao tác này sẽ xoá vĩnh viễn Topic và toàn bộ Lesson bên trong. Hãy truyền confirmDelete=true sau khi Owner xác nhận.`
            )
          );
        }
        const deleted = await getClient().deleteTopic(slug);
        return toToolText({
          action: "deleted",
          deletedSlug: deleted.deletedSlug,
          deletedTitle: deleted.deletedTitle,
        });
      } catch (error) {
        return toToolError(error);
      }
    }
  );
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
          .describe(
            "Optional Section title (pass empty string to clear Section on update)"
          ),
        description: z.string().max(1000).optional().describe("Short summary"),
        contentMarkdown: z
          .string()
          .max(80_000)
          .optional()
          .describe(
            "Lesson body in Markdown using ## H2 / ### H3 sections and > [!INFO|WARNING|ERROR|SUCCESS] callouts (do not repeat # H1 title)"
          ),
        targetSectionH2: z
          .string()
          .max(200)
          .optional()
          .describe(
            "Optional existing H2 heading title to insert into when writeMode='append'"
          ),
        status: z
          .enum(LESSON_STATUSES)
          .optional()
          .describe("Optional Lesson Status (defaults to 'known' on create)"),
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
      title: "Update CGent Lesson Status & FSRS Review",
      description:
        "Update a Lesson Status (target, learning, known) and/or record an FSRS spaced-repetition review (markReviewed, reviewOutcome: again | hard | good | easy) without touching Lesson body or triggering RAG re-indexing.",
      inputSchema: {
        lessonId: z.string().min(1).max(200).describe("Lesson ID or slug"),
        topicSlug: z
          .string()
          .max(128)
          .optional()
          .describe("Optional Topic slug hint when resolving slug"),
        status: z
          .enum(LESSON_STATUSES)
          .optional()
          .describe("New Lesson Status: target | learning | known"),
        markReviewed: z
          .boolean()
          .optional()
          .describe("Mark due Lesson as reviewed under FSRS-lite"),
        reviewOutcome: z
          .enum(FSRS_OUTCOMES)
          .optional()
          .describe("FSRS recall quality: again | hard | good | easy"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return await executeUpdateLessonProgress(getClient(), args);
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_delete_lesson",
    {
      title: "Delete CGent Lesson(s)",
      description:
        "Permanently delete one Lesson (lessonId) or multiple Lessons (lessonIds) from CGent. Requires confirmDelete=true after explicit Owner confirmation.",
      inputSchema: {
        lessonId: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe("Single Lesson ID or slug to delete"),
        lessonIds: z
          .array(z.string().min(1).max(200))
          .min(1)
          .max(50)
          .optional()
          .describe("Batch of Lesson IDs or slugs to delete"),
        topicSlug: z
          .string()
          .max(128)
          .optional()
          .describe("Optional Topic slug hint when resolving slugs"),
        confirmDelete: z
          .boolean()
          .optional()
          .default(false)
          .describe("Must be true after explicit Owner confirmation"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return await executeDeleteLessons(getClient(), {
          ...args,
          confirmDelete: args.confirmDelete ?? false,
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
        "Record an explicit Owner Memory (profile, techstack, goal, preference, or learning_note, max 300 chars) discovered in the IDE so future coding sessions follow it.",
      inputSchema: {
        content: z
          .string()
          .min(3)
          .max(500)
          .describe(
            "Concise single-rule fact, preference, or techstack note (3..300 chars)"
          ),
        kind: z
          .enum(ACCEPTED_MEMORY_KINDS)
          .describe(
            "Memory kind: profile | techstack | goal | preference | learning_note"
          ),
        scopeTopicSlug: z
          .string()
          .max(120)
          .optional()
          .describe("Optional lowercase Topic slug scope"),
        replacesMemoryId: z
          .string()
          .max(128)
          .optional()
          .describe("Optional existing Owner Memory ID being superseded"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async (args) => {
      try {
        return await executeSaveOwnerMemory(getClient(), args);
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
        "Enqueue an external article, changelog, or documentation URL into the Owner's CGent /news inbox (saving personalNote and up to 5 lowercase tags) for background extraction, summarization, and Lesson matching.",
      inputSchema: {
        url: z
          .string()
          .url()
          .max(2048)
          .describe("Public http/https URL to capture"),
        title: z
          .string()
          .max(240)
          .optional()
          .describe("Optional initial article/release title"),
        personalNote: z
          .string()
          .max(4000)
          .optional()
          .describe("Optional Owner note (defaults saveImmediately=true)"),
        tags: z
          .array(z.string().max(64))
          .max(10)
          .optional()
          .describe(
            "Optional lowercase tags (normalized to max 5 tags x 32 chars)"
          ),
        saveImmediately: z
          .boolean()
          .optional()
          .describe("Save directly to Saved/Published view"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        const queued = await getClient().captureNewsUrl(args);
        return toToolText(queued);
      } catch (error) {
        return toToolError(error);
      }
    }
  );
}
