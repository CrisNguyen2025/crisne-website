import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CgentGatewayClient } from "../client.js";
import {
  type KnowledgeRelationType,
  type LessonStatus,
  type NewsTriageAction,
  type OwnerMemoryKind,
  type OwnerMemoryStatus,
  type ProcessBatchDraftSectionInput,
  type ProcessBatchInputDto,
  type ProcessBatchSourceInput,
  type ProvenanceAuthorType,
  normalizeOwnerMemoryKind,
} from "../types.js";
import { resolveLessonUuid } from "./change-tools.js";
import { toToolError, toToolText } from "./read-tools.js";

const TOPIC_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_MEMORY_CHARS = 300;

const ACCEPTED_MEMORY_KINDS = [
  "profile",
  "techstack",
  "goal",
  "preference",
  "learning_note",
  "background",
  "note",
] as const;
const MEMORY_STATUSES = ["active", "pending", "archived"] as const;
const MEMORY_ACTIONS = ["save", "delete"] as const;
const LESSON_STATUSES = ["target", "learning", "known"] as const;
const DISTILL_ACTIONS = [
  "triage",
  "create_lesson",
  "append_to_lesson",
] as const;
const TRIAGE_ACTIONS = ["save", "dismiss", "mark_read", "reingest"] as const;
const AUTHOR_TYPES = ["human", "ai_generated", "ai_assisted"] as const;
const RELATION_TYPES = ["prerequisite", "contradicts", "relates"] as const;
const DRAFT_BLOCK_KINDS = [
  "paragraph",
  "bullet_list",
  "callout",
  "code",
] as const;
const CALLOUT_TONES = ["info", "warning", "success", "error"] as const;

function parseNormalizedMemoryContent(
  raw: string
): { ok: true; value: string } | { ok: false; error: string } {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (normalized.length < 3 || normalized.length > MAX_MEMORY_CHARS) {
    return {
      ok: false,
      error: `Nội dung Owner Memory phải từ 3..${MAX_MEMORY_CHARS} ký tự (hiện tại: ${normalized.length}). Nếu là kiến thức chi tiết dài hơn, hãy dùng cgent_save_lesson.`,
    };
  }
  return { ok: true, value: normalized };
}

function parseNormalizedScopeSlug(
  raw: string
): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (trimmed.length > 120 || !TOPIC_SLUG_PATTERN.test(trimmed)) {
    return {
      ok: false,
      error: `scopeTopicSlug "${raw}" không hợp lệ (chỉ chấp nhận slug chữ thường a-z, 0-9 và dấu gạch ngang).`,
    };
  }
  return { ok: true, value: trimmed };
}

async function executeDeleteOwnerMemory(
  client: CgentGatewayClient,
  memoryId: string | undefined,
  confirmDelete: boolean
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const id = memoryId?.trim();
  if (!id) {
    return toToolError(
      new Error("Cần truyền memoryId khi xoá Owner Memory (action='delete').")
    );
  }
  if (!confirmDelete) {
    return toToolError(
      new Error(
        `Từ chối xoá vĩnh viễn Owner Memory "${id}": hãy truyền confirmDelete=true sau khi Owner xác nhận (hoặc dùng status='archived' để lưu trữ an toàn).`
      )
    );
  }
  await client.deleteOwnerMemory(id);
  return toToolText({ action: "deleted", memoryId: id });
}

async function executeUpdateOwnerMemory(
  client: CgentGatewayClient,
  memoryId: string,
  input: {
    content?: string;
    kind?: (typeof ACCEPTED_MEMORY_KINDS)[number];
    scopeTopicSlug?: string;
    status?: OwnerMemoryStatus;
    restoreReplacedId?: string;
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const patch: {
    content?: string;
    kind?: OwnerMemoryKind;
    scopeTopicSlug?: string | null;
    status?: OwnerMemoryStatus;
    restoreReplacedId?: string;
  } = {};

  if (input.content !== undefined) {
    const parsedContent = parseNormalizedMemoryContent(input.content);
    if (!parsedContent.ok) return toToolError(new Error(parsedContent.error));
    patch.content = parsedContent.value;
  }
  if (input.kind !== undefined) {
    patch.kind = normalizeOwnerMemoryKind(input.kind);
  }
  if (input.scopeTopicSlug !== undefined) {
    const parsedScope = parseNormalizedScopeSlug(input.scopeTopicSlug);
    if (!parsedScope.ok) return toToolError(new Error(parsedScope.error));
    patch.scopeTopicSlug = parsedScope.value;
  }
  if (input.status !== undefined) {
    patch.status = input.status;
  }
  if (input.restoreReplacedId?.trim()) {
    patch.restoreReplacedId = input.restoreReplacedId.trim();
  }

  if (Object.keys(patch).length === 0) {
    return toToolError(
      new Error(
        "Cần truyền ít nhất một trường (status, content, kind, scopeTopicSlug) khi cập nhật Owner Memory."
      )
    );
  }

  const updated = await client.updateOwnerMemory(memoryId, patch);
  return toToolText({ action: "updated", memory: updated.memory });
}

async function executeSaveOwnerMemory(
  client: CgentGatewayClient,
  input: {
    action: "save" | "delete";
    memoryId?: string;
    content?: string;
    kind?: (typeof ACCEPTED_MEMORY_KINDS)[number];
    status?: OwnerMemoryStatus;
    scopeTopicSlug?: string;
    replacesMemoryId?: string;
    restoreReplacedId?: string;
    confirmDelete: boolean;
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  if (input.action === "delete") {
    return executeDeleteOwnerMemory(
      client,
      input.memoryId,
      input.confirmDelete
    );
  }

  const targetId = input.memoryId?.trim();
  if (targetId) {
    return executeUpdateOwnerMemory(client, targetId, input);
  }

  if (!input.content || !input.kind) {
    return toToolError(
      new Error(
        "Cần truyền cả content và kind khi tạo mới Owner Memory (hoặc truyền memoryId để duyệt/cập nhật bản ghi hiện có)."
      )
    );
  }

  const parsedContent = parseNormalizedMemoryContent(input.content);
  if (!parsedContent.ok) {
    return toToolError(new Error(parsedContent.error));
  }

  let normalizedScope: string | undefined;
  if (input.scopeTopicSlug?.trim()) {
    const parsedScope = parseNormalizedScopeSlug(input.scopeTopicSlug);
    if (!parsedScope.ok) {
      return toToolError(new Error(parsedScope.error));
    }
    normalizedScope = parsedScope.value ?? undefined;
  }

  const saved = await client.saveOwnerMemory({
    content: parsedContent.value,
    kind: normalizeOwnerMemoryKind(input.kind),
    scopeTopicSlug: normalizedScope,
    replacesMemoryId: input.replacesMemoryId?.trim() || undefined,
  });
  return toToolText(saved);
}

interface RawDistillSource {
  newsItemId: string;
  compactSummary?: string;
  statements: Array<{
    statementId?: string;
    text: string;
    excerpt: string;
    authorType?: ProvenanceAuthorType;
  }>;
}

function normalizeDistillSources(
  rawSources: RawDistillSource[],
  assignStatementIds: boolean
): ProcessBatchSourceInput[] {
  let counter = 1;
  return rawSources.map((src) => ({
    newsItemId: src.newsItemId.trim(),
    ...(src.compactSummary !== undefined
      ? { compactSummary: src.compactSummary.trim() || null }
      : {}),
    statements: src.statements.map((st) => {
      const explicitId = st.statementId?.trim();
      const autoId = assignStatementIds ? `S${counter}` : undefined;
      counter += 1;
      const finalId = explicitId || autoId;
      return {
        ...(finalId ? { statementId: finalId } : {}),
        text: st.text.trim(),
        excerpt: st.excerpt.trim(),
        authorType: st.authorType ?? "ai_assisted",
      };
    }),
  }));
}

async function resolveRelatedLessonLinks(
  client: CgentGatewayClient,
  links: Array<{ lessonId: string; type: KnowledgeRelationType }> | undefined,
  topicSlug?: string
): Promise<
  Array<{ lessonId: string; type: KnowledgeRelationType }> | undefined
> {
  if (!links || links.length === 0) return undefined;
  const resolved: Array<{ lessonId: string; type: KnowledgeRelationType }> = [];
  for (const link of links) {
    const lessonUuid = await resolveLessonUuid(
      client,
      link.lessonId,
      topicSlug
    );
    resolved.push({ lessonId: lessonUuid, type: link.type });
  }
  return resolved;
}

interface DistillNewsInput {
  action: (typeof DISTILL_ACTIONS)[number];
  newsItemIds?: string[];
  triageAction?: NewsTriageAction;
  topicSlug?: string;
  newTopicTitle?: string;
  section?: string;
  title?: string;
  description?: string;
  status?: LessonStatus;
  lessonId?: string;
  sources?: RawDistillSource[];
  relatedLessons?: Array<{ lessonId: string; type: KnowledgeRelationType }>;
  draft?: { sections: ProcessBatchDraftSectionInput[] };
}

async function executeTriageNews(
  client: CgentGatewayClient,
  newsItemIds: string[] | undefined,
  triageAction: NewsTriageAction | undefined
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const ids = Array.from(
    new Set((newsItemIds ?? []).map((id) => id.trim()).filter(Boolean))
  );
  if (ids.length === 0 || !triageAction) {
    return toToolError(
      new Error(
        "Cần truyền newsItemIds và triageAction (save | dismiss | mark_read | reingest) khi action='triage'."
      )
    );
  }
  const result = await client.bulkTriageNews(ids, triageAction);
  return toToolText({
    action: "triaged_news",
    triageAction,
    count: ids.length,
    result,
  });
}

function buildCreateLessonBatchPayload(
  input: DistillNewsInput,
  normalizedSources: ProcessBatchSourceInput[],
  resolvedRelations?: Array<{ lessonId: string; type: KnowledgeRelationType }>
): { ok: true; payload: ProcessBatchInputDto } | { ok: false; error: string } {
  const lessonTitle = input.title?.trim();
  const roadmapSlug = input.topicSlug?.trim() || undefined;
  const newTopicTitle = input.newTopicTitle?.trim() || undefined;
  if (!lessonTitle || (!roadmapSlug && !newTopicTitle)) {
    return {
      ok: false,
      error:
        "Cần truyền title và (topicSlug hoặc newTopicTitle) khi action='create_lesson'.",
    };
  }
  return {
    ok: true,
    payload: {
      mode: "create_lesson",
      ...(roadmapSlug ? { roadmapSlug } : {}),
      ...(newTopicTitle ? { newTopicTitle } : {}),
      ...(input.section !== undefined
        ? { section: input.section.trim() || null }
        : {}),
      title: lessonTitle,
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.status ? { status: input.status } : {}),
      sources: normalizedSources,
      ...(resolvedRelations ? { relatedLessons: resolvedRelations } : {}),
      ...(input.draft ? { draft: input.draft } : {}),
    },
  };
}

async function executeDistillNews(
  client: CgentGatewayClient,
  input: DistillNewsInput
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  if (input.action === "triage") {
    return executeTriageNews(client, input.newsItemIds, input.triageAction);
  }

  if (!input.sources || input.sources.length === 0) {
    return toToolError(
      new Error(
        `Cần truyền sources (NewsItem kèm statements & excerpt gắn Provenance) khi action='${input.action}'.`
      )
    );
  }

  const normalizedSources = normalizeDistillSources(
    input.sources,
    Boolean(input.draft)
  );
  const resolvedRelations = await resolveRelatedLessonLinks(
    client,
    input.relatedLessons,
    input.topicSlug
  );

  let payload: ProcessBatchInputDto;
  if (input.action === "append_to_lesson") {
    if (!input.lessonId?.trim()) {
      return toToolError(
        new Error(
          "Cần truyền lessonId (ID hoặc slug) khi action='append_to_lesson'."
        )
      );
    }
    const targetLessonUuid = await resolveLessonUuid(
      client,
      input.lessonId,
      input.topicSlug
    );
    payload = {
      mode: "append_to_lesson",
      lessonId: targetLessonUuid,
      sources: normalizedSources,
      ...(resolvedRelations ? { relatedLessons: resolvedRelations } : {}),
      ...(input.draft ? { draft: input.draft } : {}),
    };
  } else {
    const built = buildCreateLessonBatchPayload(
      input,
      normalizedSources,
      resolvedRelations
    );
    if (!built.ok) {
      return toToolError(new Error(built.error));
    }
    payload = built.payload;
  }

  const integrated = await client.processNewsBatchToLesson(payload);
  return toToolText({
    action: input.action,
    lesson: integrated.lesson,
    href: `/${integrated.lesson.roadmapSlug}/${integrated.lesson.slug}`,
    provenanceCount: integrated.provenanceCount,
    archivedCount: integrated.archivedCount,
    ...(integrated.relocatedSections?.length
      ? { relocatedSections: integrated.relocatedSections }
      : {}),
  });
}

const DistillStatementInputSchema = z.object({
  statementId: z.string().min(1).max(16).optional(),
  text: z
    .string()
    .min(1)
    .max(1000)
    .describe("Distilled factual claim written into the Lesson"),
  excerpt: z
    .string()
    .min(1)
    .max(1000)
    .describe("Supporting verbatim quote/summary from the NewsItem"),
  authorType: z.enum(AUTHOR_TYPES).optional().default("ai_assisted"),
});

const DistillSourceInputSchema = z.object({
  newsItemId: z.string().min(1).max(128).describe("Ready NewsItem ID"),
  compactSummary: z
    .string()
    .max(320)
    .optional()
    .describe("Optional compact archive summary stored on NewsItem"),
  statements: z.array(DistillStatementInputSchema).min(1).max(14),
});

const DistillDraftSectionSchema = z.object({
  placement: z.enum(["existing_h2", "new_h2"]),
  heading: z.string().min(1).max(120),
  blocks: z
    .array(
      z.object({
        kind: z.enum(DRAFT_BLOCK_KINDS).optional(),
        subheading: z.string().max(120).nullable().optional(),
        text: z.string().min(1).max(1200),
        items: z.array(z.string().min(1).max(320)).min(1).max(8).optional(),
        calloutTone: z.enum(CALLOUT_TONES).nullable().optional(),
        language: z.string().max(24).nullable().optional(),
        statementIds: z.array(z.string().min(1).max(16)).min(1),
      })
    )
    .min(1)
    .max(10),
});

export function registerMemoryAndNewsTools(
  server: McpServer,
  getClient: () => CgentGatewayClient
): void {
  server.registerTool(
    "cgent_save_owner_memory",
    {
      title: "Manage CGent Owner Memory Lifecycle",
      description:
        "Create an explicit Owner Memory (3..300 chars) when memoryId is omitted, or approve (pending -> active, auto-archiving replacesMemoryId), edit, archive (status='archived'), or delete (action='delete' + confirmDelete=true) an existing Owner Memory.",
      inputSchema: {
        action: z
          .enum(MEMORY_ACTIONS)
          .optional()
          .default("save")
          .describe("Operation: save (create or update) | delete"),
        memoryId: z
          .string()
          .max(128)
          .optional()
          .describe(
            "Existing Owner Memory ID to approve/edit/archive/delete; omit to create new"
          ),
        content: z
          .string()
          .min(3)
          .max(500)
          .optional()
          .describe(
            "Concise single-rule fact, preference, or techstack note (3..300 chars; required on create)"
          ),
        kind: z
          .enum(ACCEPTED_MEMORY_KINDS)
          .optional()
          .describe(
            "Memory kind: profile | techstack | goal | preference | learning_note (required on create)"
          ),
        status: z
          .enum(MEMORY_STATUSES)
          .optional()
          .describe(
            "Target lifecycle status when updating: active (approve pending) | pending | archived"
          ),
        scopeTopicSlug: z
          .string()
          .max(120)
          .optional()
          .describe(
            "Optional lowercase Topic slug scope (pass empty string on update to reset to global)"
          ),
        replacesMemoryId: z
          .string()
          .max(128)
          .optional()
          .describe("Optional existing Owner Memory ID superseded on create"),
        restoreReplacedId: z
          .string()
          .max(128)
          .optional()
          .describe(
            "Optional archived Owner Memory ID to restore when archiving/reverting"
          ),
        confirmDelete: z
          .boolean()
          .optional()
          .default(false)
          .describe("Must be true when action='delete'"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async (args) => {
      try {
        return await executeSaveOwnerMemory(getClient(), {
          ...args,
          action: args.action ?? "save",
          confirmDelete: args.confirmDelete ?? false,
        });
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

  server.registerTool(
    "cgent_distill_news_to_lesson",
    {
      title: "Triage or Distill CGent News into Lesson with Provenance",
      description:
        "Triage /news items (save | dismiss | mark_read | reingest) when action='triage', or distill ready NewsItem(s) into a new or existing Lesson with statement-level <span data-provenance-ref> markers, immutable R2 snapshot copy, KnowledgeRelation links, and savedArchived compact summary.",
      inputSchema: {
        action: z
          .enum(DISTILL_ACTIONS)
          .describe("Operation: triage | create_lesson | append_to_lesson"),
        newsItemIds: z
          .array(z.string().min(1).max(128))
          .min(1)
          .max(50)
          .optional()
          .describe("Target NewsItem IDs when action='triage'"),
        triageAction: z
          .enum(TRIAGE_ACTIONS)
          .optional()
          .describe(
            "Bulk triage action: save | dismiss | mark_read | reingest"
          ),
        topicSlug: z
          .string()
          .max(128)
          .optional()
          .describe(
            "Target Topic slug (for create_lesson or resolving lessonId slug)"
          ),
        newTopicTitle: z
          .string()
          .max(120)
          .optional()
          .describe(
            "Create/reuse a Topic by title if topicSlug does not exist yet"
          ),
        section: z
          .string()
          .max(120)
          .optional()
          .describe("Optional Section title when action='create_lesson'"),
        title: z
          .string()
          .max(240)
          .optional()
          .describe("Lesson title when action='create_lesson'"),
        description: z
          .string()
          .max(500)
          .optional()
          .describe("Optional Lesson description when action='create_lesson'"),
        status: z
          .enum(LESSON_STATUSES)
          .optional()
          .describe("Optional Lesson Status when action='create_lesson'"),
        lessonId: z
          .string()
          .max(200)
          .optional()
          .describe(
            "Existing Lesson ID or slug when action='append_to_lesson'"
          ),
        sources: z
          .array(DistillSourceInputSchema)
          .min(1)
          .max(20)
          .optional()
          .describe(
            "Ready NewsItem sources with extracted statements and excerpts"
          ),
        relatedLessons: z
          .array(
            z.object({
              lessonId: z.string().min(1).max(200),
              type: z.enum(RELATION_TYPES),
            })
          )
          .max(10)
          .optional()
          .describe("Optional KnowledgeRelation links to create alongside"),
        draft: z
          .object({
            sections: z.array(DistillDraftSectionSchema).min(1).max(6),
          })
          .optional()
          .describe(
            "Optional structured H2 sections/blocks referencing statementIds (S1..Sn)"
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async (args) => {
      try {
        return await executeDistillNews(getClient(), args);
      } catch (error) {
        return toToolError(error);
      }
    }
  );
}
