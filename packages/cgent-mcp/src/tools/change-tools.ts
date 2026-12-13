import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CgentGatewayClient } from "../client.js";
import { validateLessonMarkdown } from "../editorial-contract.js";
import {
  appendOrMergeLessonHtml,
  extractProvenanceMarkerKeys,
  markdownToLessonHtml,
  replaceH2InLessonHtml,
} from "../markdown.js";
import type {
  FsrsReviewOutcome,
  KnowledgeRelationStatus,
  KnowledgeRelationType,
  LessonDetailDto,
  LessonStatus,
} from "../types.js";
import { toToolError, toToolText } from "./read-tools.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LESSON_STATUSES = ["target", "learning", "known"] as const;
const FSRS_OUTCOMES = ["again", "hard", "good", "easy"] as const;
const WRITE_MODES = ["append", "replace_h2", "replace"] as const;
const SECTION_ACTIONS = [
  "create",
  "rename",
  "dissolve",
  "reorder_sections",
  "reorder_lessons",
] as const;
const RELATION_ACTIONS = ["upsert", "update_status", "remove"] as const;
const RELATION_TYPES = ["prerequisite", "contradicts", "relates"] as const;
const RELATION_STATUSES = ["accepted", "dismissed", "pending_review"] as const;

type WriteMode = (typeof WRITE_MODES)[number];

function resolveAppliedWriteMode(
  renderedHtml: string,
  mergedIntoH2: boolean,
  replacedH2: boolean,
  writeMode: WriteMode
): "merged_h2" | "replaced_h2" | "append" | "replace" | "metadata_only" {
  if (!renderedHtml) return "metadata_only";
  if (replacedH2) return "replaced_h2";
  if (mergedIntoH2) return "merged_h2";
  return writeMode === "replace_h2" ? "append" : writeMode;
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
  writeMode: WriteMode;
  confirmOverwrite: boolean;
}

function buildUpdatedHtml(
  existingHtml: string | null,
  renderedHtml: string,
  writeMode: WriteMode,
  confirmOverwrite: boolean,
  lessonTitle: string,
  targetSectionH2?: string
):
  | {
      ok: true;
      html: string;
      preservedMarkers: number;
      orphanedMarkers: number;
      mergedIntoH2: boolean;
      replacedH2: boolean;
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
      reason: `Từ chối ghi đè toàn bài "${lessonTitle}"${provNote}. Hãy dùng writeMode="append" / "replace_h2", hoặc truyền confirmOverwrite=true sau khi Owner xác nhận.`,
    };
  }

  if (writeMode === "replace_h2") {
    const heading = targetSectionH2?.trim();
    if (!heading) {
      return {
        ok: false,
        reason:
          'Cần truyền targetSectionH2 (tiêu đề mục ## H2 cần viết lại) khi dùng writeMode="replace_h2".',
      };
    }
    if (!current) {
      return {
        ok: true,
        html: renderedHtml,
        preservedMarkers: 0,
        orphanedMarkers: 0,
        mergedIntoH2: false,
        replacedH2: false,
      };
    }
    const replaced = replaceH2InLessonHtml(current, renderedHtml, heading);
    return {
      ok: true,
      html: replaced.html,
      preservedMarkers: replaced.preservedMarkers,
      orphanedMarkers: replaced.orphanedMarkers,
      mergedIntoH2: false,
      replacedH2: replaced.replacedH2,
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
      orphanedMarkers: 0,
      mergedIntoH2: merged.mergedIntoH2,
      replacedH2: false,
    };
  }

  return {
    ok: true,
    html: renderedHtml,
    preservedMarkers: 0,
    orphanedMarkers: markerKeys.length,
    mergedIntoH2: false,
    replacedH2: false,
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
  const isCreating = !input.lessonId?.trim();
  const validation = validateLessonMarkdown(input.contentMarkdown ?? "", {
    isFullBody: isCreating || input.writeMode === "replace",
  });
  if (!validation.ok) {
    return toToolError(
      new Error(validation.error ?? "Bản nháp Lesson không hợp lệ.")
    );
  }
  const warningFields =
    validation.warnings.length > 0
      ? { editorialWarnings: validation.warnings }
      : {};

  const renderedHtml = input.contentMarkdown
    ? markdownToLessonHtml(input.contentMarkdown, {
        lessonTitle: input.title,
      })
    : "";

  if (isCreating) {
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
      ...warningFields,
    });
  }

  const existing = await client.getLesson(
    input.lessonId!.trim(),
    input.topicSlug.trim()
  );
  let preservedMarkers = extractProvenanceMarkerKeys(existing.content).length;
  let orphanedMarkers = 0;
  let mergedIntoH2 = false;
  let replacedH2 = false;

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
    orphanedMarkers = built.orphanedMarkers;
    mergedIntoH2 = built.mergedIntoH2;
    replacedH2 = built.replacedH2;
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
      replacedH2,
      input.writeMode
    ),
    lessonId: existing.id,
    slug: existing.slug,
    preservedProvenanceMarkers: preservedMarkers,
    ...(orphanedMarkers > 0 ? { orphanedProvenanceMarkers: orphanedMarkers } : {}),
    href: `/${finalTopicSlug}/${existing.slug}`,
    ...warningFields,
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

export async function resolveLessonUuid(
  client: CgentGatewayClient,
  idOrSlug: string,
  topicSlug?: string
): Promise<string> {
  const trimmed = idOrSlug.trim();
  if (UUID_PATTERN.test(trimmed)) {
    return trimmed;
  }
  const lesson = await client.getLesson(trimmed, topicSlug);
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
    const resolvedId = await resolveLessonUuid(client, target, input.topicSlug);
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

function normalizeSectionKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

async function executeReorderSections(
  client: CgentGatewayClient,
  topicSlug: string,
  orderedSections: string[] | undefined
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const entries = (orderedSections ?? []).map((s) => s.trim()).filter(Boolean);
  if (entries.length === 0) {
    return toToolError(
      new Error(
        "Cần truyền orderedSections (danh sách Section ID hoặc tiêu đề) khi action='reorder_sections'."
      )
    );
  }

  const current = await client.listSections(topicSlug);
  const records = [...(current.sectionRecords ?? [])];
  const implicitKeys = new Set(current.sections.map(normalizeSectionKey));
  const resolvedIds: string[] = [];

  for (const entry of entries) {
    const entryKey = normalizeSectionKey(entry);
    let match = records.find(
      (rec) => rec.id === entry || normalizeSectionKey(rec.title) === entryKey
    );
    if (!match && implicitKeys.has(entryKey)) {
      const created = await client.createSection(topicSlug, { title: entry });
      match = created.section;
      records.push(match);
    }
    if (!match) {
      return toToolError(
        new Error(
          `Không tìm thấy Section "${entry}" trong Topic "${topicSlug}".`
        )
      );
    }
    if (!resolvedIds.includes(match.id)) {
      resolvedIds.push(match.id);
    }
  }

  for (const rec of records) {
    if (!resolvedIds.includes(rec.id)) {
      resolvedIds.push(rec.id);
    }
  }

  const result = await client.reorderSections(topicSlug, resolvedIds);
  return toToolText({
    action: "reordered_sections",
    topicSlug,
    reorderedCount: result.reordered,
    orderedSectionIds: resolvedIds,
  });
}

async function executeReorderLessons(
  client: CgentGatewayClient,
  topicSlug: string,
  orderedLessons: string[] | undefined
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const entries = (orderedLessons ?? []).map((s) => s.trim()).filter(Boolean);
  if (entries.length === 0) {
    return toToolError(
      new Error(
        "Cần truyền orderedLessons (danh sách Lesson ID hoặc slug) khi action='reorder_lessons'."
      )
    );
  }

  const outline = await client.getTopicOutline(topicSlug);
  const resolvedIds: string[] = [];

  for (const entry of entries) {
    const match = outline.items.find(
      (it) => it.id === entry || it.slug === entry
    );
    if (!match) {
      return toToolError(
        new Error(
          `Không tìm thấy Lesson "${entry}" trong Topic "${topicSlug}".`
        )
      );
    }
    if (!resolvedIds.includes(match.id)) {
      resolvedIds.push(match.id);
    }
  }

  for (const item of outline.items) {
    if (!resolvedIds.includes(item.id)) {
      resolvedIds.push(item.id);
    }
  }

  await client.reorderLessons(resolvedIds);
  return toToolText({
    action: "reordered_lessons",
    topicSlug,
    reorderedCount: resolvedIds.length,
    orderedLessonIds: resolvedIds,
  });
}

async function executeManageSections(
  client: CgentGatewayClient,
  input: {
    action: (typeof SECTION_ACTIONS)[number];
    topicSlug: string;
    title?: string;
    description?: string;
    from?: string;
    to?: string;
    orderedSections?: string[];
    orderedLessons?: string[];
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const slug = input.topicSlug.trim();

  if (input.action === "create") {
    const title = input.title?.trim();
    if (!title) {
      return toToolError(
        new Error("Cần truyền title khi tạo Section mới (action='create').")
      );
    }
    const created = await client.createSection(slug, {
      title,
      description: input.description,
    });
    return toToolText({
      action: "created_section",
      topicSlug: slug,
      section: created.section,
    });
  }

  if (input.action === "rename") {
    const from = input.from?.trim();
    const to = input.to?.trim();
    if (!from || !to) {
      return toToolError(
        new Error(
          "Cần truyền cả from và to khi đổi tên Section (action='rename')."
        )
      );
    }
    const renamed = await client.renameSection(slug, { from, to });
    return toToolText({
      action: "renamed_section",
      topicSlug: slug,
      from,
      section: renamed.section,
      updatedLessons: renamed.renamed,
    });
  }

  if (input.action === "dissolve") {
    const sectionName = (input.title ?? input.from)?.trim();
    if (!sectionName) {
      return toToolError(
        new Error(
          "Cần truyền title (tên Section cần giải tán, không xoá Lesson) khi action='dissolve'."
        )
      );
    }
    const dissolved = await client.dissolveSection(slug, sectionName);
    return toToolText({
      action: "dissolved_section",
      topicSlug: slug,
      section: sectionName,
      unassignedLessons: dissolved.dissolved,
    });
  }

  if (input.action === "reorder_sections") {
    return executeReorderSections(client, slug, input.orderedSections);
  }

  return executeReorderLessons(client, slug, input.orderedLessons);
}

async function executeManageLessonRelation(
  client: CgentGatewayClient,
  input: {
    action: (typeof RELATION_ACTIONS)[number];
    lessonId: string;
    targetLessonId: string;
    topicSlug?: string;
    targetTopicSlug?: string;
    relationType?: KnowledgeRelationType;
    status?: KnowledgeRelationStatus;
    note?: string;
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const sourceId = await resolveLessonUuid(
    client,
    input.lessonId,
    input.topicSlug
  );
  const targetId = await resolveLessonUuid(
    client,
    input.targetLessonId,
    input.targetTopicSlug ?? input.topicSlug
  );

  if (sourceId === targetId) {
    return toToolError(
      new Error("Không thể tạo quan hệ giữa một Lesson với chính nó.")
    );
  }

  if (input.action === "remove") {
    const res = await client.deleteLessonRelation(
      sourceId,
      targetId,
      input.relationType
    );
    return toToolText({
      action: "removed_relation",
      lessonId: sourceId,
      targetLessonId: targetId,
      ...(input.relationType ? { relationType: input.relationType } : {}),
      deleted: res.deleted,
    });
  }

  if (!input.relationType) {
    return toToolError(
      new Error(
        `Cần truyền relationType (prerequisite | contradicts | relates) khi action='${input.action}'.`
      )
    );
  }

  if (input.action === "update_status") {
    if (!input.status) {
      return toToolError(
        new Error(
          "Cần truyền status (accepted | dismissed | pending_review) khi action='update_status'."
        )
      );
    }
    const updated = await client.updateLessonRelation(sourceId, {
      targetLessonId: targetId,
      relationType: input.relationType,
      status: input.status,
      ...(input.note !== undefined ? { note: input.note } : {}),
    });
    return toToolText({
      action: "updated_relation_status",
      lessonId: sourceId,
      targetLessonId: targetId,
      relationType: input.relationType,
      status: updated.status,
    });
  }

  await client.upsertLessonRelation(sourceId, {
    targetLessonId: targetId,
    relationType: input.relationType,
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.note !== undefined ? { note: input.note } : {}),
  });
  return toToolText({
    action: "upserted_relation",
    lessonId: sourceId,
    targetLessonId: targetId,
    relationType: input.relationType,
    ...(input.status ? { status: input.status } : {}),
  });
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
        "Save engineering findings from the IDE into a CGent Lesson. Creates a new Lesson when lessonId is omitted; appends safely by default, rewrites one section cleanly with writeMode='replace_h2' + targetSectionH2, or overwrites the full body with writeMode='replace' + confirmOverwrite=true.",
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
            "Existing H2 heading title to insert into (writeMode='append') or rewrite in-place (writeMode='replace_h2')"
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
            "append inserts safely; replace_h2 rewrites targetSectionH2 while keeping other H2s & Provenance; replace overwrites full body"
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
    "cgent_manage_sections",
    {
      title: "Manage CGent Sections & Lesson Ordering",
      description:
        "Create, rename, dissolve (without deleting Lessons), or reorder ordered Sections ('Chương') inside a Topic, or reorder Lessons within a Topic.",
      inputSchema: {
        action: z
          .enum(SECTION_ACTIONS)
          .describe(
            "Operation: create | rename | dissolve | reorder_sections | reorder_lessons"
          ),
        topicSlug: z.string().min(1).max(128).describe("Target Topic slug"),
        title: z
          .string()
          .max(120)
          .optional()
          .describe("Section title when action='create' or action='dissolve'"),
        description: z
          .string()
          .max(500)
          .optional()
          .describe("Optional Section summary when action='create'"),
        from: z
          .string()
          .max(120)
          .optional()
          .describe("Current Section title when action='rename'"),
        to: z
          .string()
          .max(120)
          .optional()
          .describe("New Section title when action='rename'"),
        orderedSections: z
          .array(z.string().min(1).max(128))
          .min(1)
          .max(50)
          .optional()
          .describe(
            "Ordered Section IDs or titles when action='reorder_sections'"
          ),
        orderedLessons: z
          .array(z.string().min(1).max(200))
          .min(1)
          .max(200)
          .optional()
          .describe(
            "Ordered Lesson IDs or slugs when action='reorder_lessons'"
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return await executeManageSections(getClient(), args);
      } catch (error) {
        return toToolError(error);
      }
    }
  );

  server.registerTool(
    "cgent_manage_lesson_relation",
    {
      title: "Manage CGent Lesson Relations & Contradictions",
      description:
        "Create, update status (accepted | dismissed | pending_review), or remove KnowledgeRelation links (prerequisite | contradicts | relates) between two CGent Lessons. For prerequisite (directed DAG, cycles rejected), lessonId is the prerequisite Lesson and targetLessonId is the dependent Lesson unlocked by it.",
      inputSchema: {
        action: z
          .enum(RELATION_ACTIONS)
          .optional()
          .default("upsert")
          .describe("Operation: upsert (default) | update_status | remove"),
        lessonId: z
          .string()
          .min(1)
          .max(200)
          .describe(
            "Source Lesson ID or slug (for prerequisite: the foundational Lesson required first)"
          ),
        targetLessonId: z
          .string()
          .min(1)
          .max(200)
          .describe(
            "Target Lesson ID or slug (for prerequisite: the dependent Lesson unlocked next)"
          ),
        topicSlug: z
          .string()
          .max(128)
          .optional()
          .describe("Optional Topic slug hint for lessonId"),
        targetTopicSlug: z
          .string()
          .max(128)
          .optional()
          .describe("Optional Topic slug hint for targetLessonId"),
        relationType: z
          .enum(RELATION_TYPES)
          .optional()
          .describe("Relation type: prerequisite | contradicts | relates"),
        status: z
          .enum(RELATION_STATUSES)
          .optional()
          .describe(
            "Relation review status: accepted | dismissed | pending_review"
          ),
        note: z
          .string()
          .max(400)
          .optional()
          .describe(
            "Optional context note explaining the link or contradiction"
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return await executeManageLessonRelation(getClient(), {
          ...args,
          action: args.action ?? "upsert",
        });
      } catch (error) {
        return toToolError(error);
      }
    }
  );
}
