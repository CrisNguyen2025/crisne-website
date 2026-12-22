import { registerNewsAgentTools } from "./news-agent-tools.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CgentApiError, type CgentGatewayClient } from "../client.js";
import { validateLessonMarkdown } from "../editorial-contract.js";
import {
  type DraftLessonSkippedDto,
  type KnowledgeRelationType,
  type LessonStatus,
  type MatchLessonsResponseDto,
  type NewsTriageAction,
  type OwnerMemoryKind,
  type OwnerMemoryStatus,
  type OwnerMemoryTtlPreset,
  type ProcessBatchDraftMetaInput,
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
const MEMORY_TTL_PRESETS = ["1h", "24h", "7d", "30d", "none"] as const;
const LESSON_STATUSES = ["target", "learning", "known"] as const;
const DISTILL_ACTIONS = [
  "match",
  "triage",
  "create_lesson",
  "append_to_lesson",
] as const;
const TRIAGE_ACTIONS = ["save", "dismiss", "mark_read", "reingest"] as const;
const MATCH_MODES = ["cbot", "keyword"] as const;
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
    ttl?: OwnerMemoryTtlPreset;
    validTo?: string | null;
  }
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const patch: {
    content?: string;
    kind?: OwnerMemoryKind;
    scopeTopicSlug?: string | null;
    status?: OwnerMemoryStatus;
    restoreReplacedId?: string;
    ttl?: OwnerMemoryTtlPreset;
    validTo?: string | null;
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
  if (input.ttl !== undefined) {
    patch.ttl = input.ttl;
  }
  if (input.validTo !== undefined) {
    patch.validTo = input.validTo;
  }

  if (Object.keys(patch).length === 0) {
    return toToolError(
      new Error(
        "Cần truyền ít nhất một trường (status, content, kind, scopeTopicSlug, ttl, validTo) khi cập nhật Owner Memory."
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
    ttl?: OwnerMemoryTtlPreset;
    validTo?: string | null;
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
    ttl: input.ttl,
    validTo: input.validTo,
  });
  return toToolText(saved);
}

interface RawDistillSource {
  newsItemId: string;
  compactSummary?: string;
  statements?: Array<{
    statementId?: string;
    text: string;
    excerpt: string;
    authorType?: ProvenanceAuthorType;
  }>;
}

const MAX_BATCH_STATEMENTS = 30;
const MAX_SOURCE_STATEMENTS = 14;

function extractAutoClaimsFromNews(item: {
  takeaways: string[];
  tldr: string | null;
}): string[] {
  if (item.takeaways.length > 0) {
    return item.takeaways;
  }
  if (item.tldr) {
    return [item.tldr];
  }
  return [];
}

async function hydrateRawSources(
  client: CgentGatewayClient,
  rawSources: RawDistillSource[]
): Promise<
  | {
      ok: true;
      sources: Array<
        Required<Pick<RawDistillSource, "newsItemId" | "statements">> & {
          compactSummary?: string;
        }
      >;
    }
  | { ok: false; error: string }
> {
  let remainingBudget = MAX_BATCH_STATEMENTS;
  const hydrated: Array<
    Required<Pick<RawDistillSource, "newsItemId" | "statements">> & {
      compactSummary?: string;
    }
  > = [];

  for (const src of rawSources) {
    const newsId = src.newsItemId.trim();
    if (src.statements && src.statements.length > 0) {
      const clipped = src.statements.slice(0, remainingBudget);
      remainingBudget -= clipped.length;
      hydrated.push({
        newsItemId: newsId,
        ...(src.compactSummary !== undefined
          ? { compactSummary: src.compactSummary }
          : {}),
        statements: clipped,
      });
      continue;
    }

    const item = await client.getNewsItem(newsId);
    const rawClaims = extractAutoClaimsFromNews(item);
    if (rawClaims.length === 0) {
      return {
        ok: false,
        error: `NewsItem "${newsId}" chưa có takeaways hoặc tldr sẵn sàng để chưng cất.`,
      };
    }

    const cap = Math.min(MAX_SOURCE_STATEMENTS, remainingBudget);
    const autoStatements = rawClaims.slice(0, cap).map((claim) => ({
      text: claim.replace(/\*\*/g, "").trim().slice(0, 1000),
      excerpt: claim.trim().slice(0, 1000),
      authorType: "ai_generated" as const,
    }));
    remainingBudget -= autoStatements.length;
    hydrated.push({
      newsItemId: newsId,
      compactSummary:
        src.compactSummary ?? (item.tldr ?? item.title).slice(0, 320),
      statements: autoStatements,
    });
  }

  return { ok: true, sources: hydrated };
}

function normalizeDistillSources(
  rawSources: Array<
    Required<Pick<RawDistillSource, "newsItemId" | "statements">> & {
      compactSummary?: string;
    }
  >,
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
  matchMode?: (typeof MATCH_MODES)[number];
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
  useCbotDraft?: boolean;
}

const CONTENT_TYPE_TAGS = new Set(["tin-moi", "tip", "tutorial", "quan-diem", "tuyen-dung"]);

function deriveMatchKeywordQuery(item: {
  title: string;
  tags: string[];
}): string {
  const domainTag = item.tags.find((t) => !CONTENT_TYPE_TAGS.has(t));
  if (domainTag) {
    return domainTag;
  }
  return item.title.split(/\s+/).slice(0, 3).join(" ").slice(0, 80);
}

async function fallbackMatchNewsViaKeyword(
  client: CgentGatewayClient,
  ids: string[]
): Promise<Record<string, MatchLessonsResponseDto>> {
  const results: Record<string, MatchLessonsResponseDto> = {};
  for (const id of ids) {
    const item = await client.getNewsItem(id);
    const query = deriveMatchKeywordQuery(item);
    const hits = await client.searchKnowledge({
      query,
      mode: "keyword",
      limit: 5,
    });
    const top = hits.items[0];
    results[id] = {
      suggestedTopicSlug: top?.topic_slug ?? null,
      suggestedTopicTitle: top?.topic_title ?? null,
      suggestedSection: top?.section ?? null,
      recommendedAction: top ? "append_existing" : "new_topic",
      matches: hits.items.map((h) => ({
        lessonId: h.lesson_id,
        lesson_slug: h.lesson_slug ?? "",
        lessonSlug: h.lesson_slug ?? "",
        title: h.title,
        topicSlug: h.topic_slug,
        topicTitle: h.topic_title,
        section: h.section,
        score: h.score,
        duplicateWarning: false,
        versionUpdateHint: false,
        contradictionWarning: false,
      })),
    };
  }
  return results;
}

async function executeMatchNews(
  client: CgentGatewayClient,
  newsItemIds: string[] | undefined,
  matchMode: (typeof MATCH_MODES)[number] = "cbot"
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  const ids = Array.from(
    new Set((newsItemIds ?? []).map((id) => id.trim()).filter(Boolean))
  );
  if (ids.length === 0) {
    return toToolError(
      new Error(
        "Cần truyền newsItemIds (1..50 NewsItem ID) khi action='match' để đối chiếu Lesson."
      )
    );
  }
  if (matchMode === "keyword") {
    const keywordResults = await fallbackMatchNewsViaKeyword(client, ids);
    return toToolText({
      action: "matched_news",
      matchMode: "keyword",
      count: ids.length,
      results: keywordResults,
      failedIds: [],
    });
  }
  try {
    const matched = await client.matchNewsLessonsBatch(ids);
    return toToolText({
      action: "matched_news",
      matchMode: "cbot",
      count: ids.length,
      results: matched.results,
      failedIds: matched.failedIds,
    });
  } catch (error) {
    if (!isRecoverableDraftError(error)) {
      throw error;
    }
    const fallbackResults = await fallbackMatchNewsViaKeyword(client, ids);
    return toToolText({
      action: "matched_news",
      fallbackUsed: "keyword_search",
      count: ids.length,
      results: fallbackResults,
      failedIds: [],
    });
  }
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

type PreparedDraftOutcome =
  | {
      kind: "manual";
      draft: { sections: ProcessBatchDraftSectionInput[] };
    }
  | { kind: "raw_only" }
  | {
      kind: "all_skipped";
      skipped: DraftLessonSkippedDto[];
      traceId: string | null;
    }
  | {
      kind: "cbot";
      draft: { sections: ProcessBatchDraftSectionInput[] };
      draftMeta: ProcessBatchDraftMetaInput;
      skipped: DraftLessonSkippedDto[];
      traceId: string | null;
    }
  | { kind: "raw_fallback"; reason: string };

function isRecoverableDraftError(error: unknown): boolean {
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

async function resolveDraftForProcessBatch(
  client: CgentGatewayClient,
  input: DistillNewsInput,
  normalizedSources: ProcessBatchSourceInput[],
  mode: "create_lesson" | "append_to_lesson",
  targetLessonUuid?: string
): Promise<PreparedDraftOutcome> {
  if (input.draft) {
    return { kind: "manual", draft: input.draft };
  }
  if (input.useCbotDraft !== true) {
    return { kind: "raw_only" };
  }

  const statements = normalizedSources.flatMap((src) =>
    src.statements.map((st) => ({
      id: st.statementId ?? "S1",
      newsItemId: src.newsItemId,
      text: st.text.slice(0, 600),
    }))
  );

  try {
    const res = await client.draftNewsLessonWithCbot({
      mode,
      ...(targetLessonUuid ? { lessonId: targetLessonUuid } : {}),
      ...(input.topicSlug?.trim()
        ? { roadmapSlug: input.topicSlug.trim() }
        : {}),
      ...(input.newTopicTitle?.trim()
        ? { newTopicTitle: input.newTopicTitle.trim() }
        : {}),
      ...(input.section !== undefined
        ? { section: input.section.trim() || null }
        : {}),
      title: input.title?.trim() || "Existing Lesson",
      statements,
    });

    if (res.mode !== "draft" || !res.draft) {
      return { kind: "raw_fallback", reason: res.reason ?? "unavailable" };
    }
    if (res.draft.sections.length === 0) {
      return {
        kind: "all_skipped",
        skipped: res.draft.skipped,
        traceId: res.draft.traceId,
      };
    }

    const totalBlocks = res.draft.sections.reduce(
      (sum, sec) => sum + sec.blocks.length,
      0
    );
    return {
      kind: "cbot",
      draft: { sections: res.draft.sections },
      draftMeta: {
        traceId: res.draft.traceId,
        totalBlocks,
        editedBlocks: 0,
        removedBlocks: 0,
        restoredSkipped: 0,
      },
      skipped: res.draft.skipped,
      traceId: res.draft.traceId,
    };
  } catch (error) {
    if (isRecoverableDraftError(error)) {
      return { kind: "raw_fallback", reason: "unavailable" };
    }
    throw error;
  }
}

function draftSectionsToMarkdown(
  sections: ProcessBatchDraftSectionInput[]
): string {
  const parts: string[] = [];
  for (const sec of sections) {
    parts.push(`## ${sec.heading}`);
    for (const block of sec.blocks) {
      if (block.subheading) {
        parts.push(`### ${block.subheading}`);
      }
      if (block.kind === "code") {
        parts.push(`\`\`\`${block.language ?? ""}\n${block.text}\n\`\`\``);
      } else if (block.items && block.items.length > 0) {
        parts.push(block.items.map((item) => `- ${item}`).join("\n"));
      } else {
        parts.push(block.text);
      }
    }
  }
  return parts.join("\n\n");
}

function validateAgentDraftIfProvided(
  draft: { sections: ProcessBatchDraftSectionInput[] } | undefined
): { ok: true; warnings: string[] } | { ok: false; error: string } {
  if (!draft) {
    return { ok: true, warnings: [] };
  }
  const validation = validateLessonMarkdown(
    draftSectionsToMarkdown(draft.sections),
    { isFullBody: true }
  );
  if (!validation.ok) {
    return {
      ok: false,
      error: validation.error ?? "Bản nháp draft không hợp lệ theo Editorial Contract.",
    };
  }
  return { ok: true, warnings: validation.warnings };
}

function attachDraftFields(
  outcome: Exclude<PreparedDraftOutcome, { kind: "all_skipped" }>
): {
  draft?: { sections: ProcessBatchDraftSectionInput[] };
  draftMeta?: ProcessBatchDraftMetaInput;
} {
  if (outcome.kind === "manual") {
    return { draft: outcome.draft };
  }
  if (outcome.kind === "cbot") {
    return { draft: outcome.draft, draftMeta: outcome.draftMeta };
  }
  return {};
}

function buildCreateLessonBatchPayload(
  input: DistillNewsInput,
  normalizedSources: ProcessBatchSourceInput[],
  draftFields: {
    draft?: { sections: ProcessBatchDraftSectionInput[] };
    draftMeta?: ProcessBatchDraftMetaInput;
  },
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
      ...draftFields,
    },
  };
}

async function resolveAppendTargetUuid(
  client: CgentGatewayClient,
  mode: "create_lesson" | "append_to_lesson",
  lessonId: string | undefined,
  topicSlug: string | undefined
): Promise<{ ok: true; uuid?: string } | { ok: false; error: string }> {
  if (mode !== "append_to_lesson") {
    return { ok: true };
  }
  if (!lessonId?.trim()) {
    return {
      ok: false,
      error: "Cần truyền lessonId (ID hoặc slug) khi action='append_to_lesson'.",
    };
  }
  const uuid = await resolveLessonUuid(client, lessonId, topicSlug);
  return { ok: true, uuid };
}

function formatIntegrateSuccess(
  mode: "create_lesson" | "append_to_lesson",
  draftOutcome: Exclude<PreparedDraftOutcome, { kind: "all_skipped" }>,
  integrated: Awaited<ReturnType<CgentGatewayClient["processNewsBatchToLesson"]>>,
  warnings: string[]
) {
  return toToolText({
    action: mode,
    draftSource: draftOutcome.kind,
    ...(draftOutcome.kind === "cbot"
      ? {
          traceId: draftOutcome.traceId,
          skippedCount: draftOutcome.skipped.length,
        }
      : {}),
    lesson: integrated.lesson,
    href: `/${integrated.lesson.roadmapSlug}/${integrated.lesson.slug}`,
    provenanceCount: integrated.provenanceCount,
    archivedCount: integrated.archivedCount,
    ...(integrated.relocatedSections?.length
      ? { relocatedSections: integrated.relocatedSections }
      : {}),
    ...(warnings.length > 0 ? { editorialWarnings: warnings } : {}),
  });
}

async function executeIntegrateNewsBatch(
  client: CgentGatewayClient,
  input: DistillNewsInput,
  mode: "create_lesson" | "append_to_lesson"
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  if (!input.sources || input.sources.length === 0) {
    return toToolError(
      new Error(`Cần truyền sources (danh sách NewsItem) khi action='${mode}'.`)
    );
  }

  const agentDraftCheck = validateAgentDraftIfProvided(input.draft);
  if (!agentDraftCheck.ok) {
    return toToolError(new Error(agentDraftCheck.error));
  }

  const targetRes = await resolveAppendTargetUuid(
    client,
    mode,
    input.lessonId,
    input.topicSlug
  );
  if (!targetRes.ok) {
    return toToolError(new Error(targetRes.error));
  }
  const targetLessonUuid = targetRes.uuid;

  const hydrated = await hydrateRawSources(client, input.sources);
  if (!hydrated.ok) {
    return toToolError(new Error(hydrated.error));
  }

  const shouldAssignIds = Boolean(input.draft) || input.useCbotDraft === true;
  const normalizedSources = normalizeDistillSources(
    hydrated.sources,
    shouldAssignIds
  );

  const draftOutcome = await resolveDraftForProcessBatch(
    client,
    input,
    normalizedSources,
    mode,
    targetLessonUuid
  );
  if (draftOutcome.kind === "all_skipped") {
    return toToolText({
      action: "skipped_by_cbot",
      draftSource: "cbot",
      traceId: draftOutcome.traceId,
      skipped: draftOutcome.skipped,
    });
  }

  const draftFields = attachDraftFields(draftOutcome);
  const resolvedRelations = await resolveRelatedLessonLinks(
    client,
    input.relatedLessons,
    input.topicSlug
  );

  let payload: ProcessBatchInputDto;
  if (mode === "append_to_lesson") {
    payload = {
      mode: "append_to_lesson",
      lessonId: targetLessonUuid!,
      sources: normalizedSources,
      ...(resolvedRelations ? { relatedLessons: resolvedRelations } : {}),
      ...draftFields,
    };
  } else {
    const built = buildCreateLessonBatchPayload(
      input,
      normalizedSources,
      draftFields,
      resolvedRelations
    );
    if (!built.ok) {
      return toToolError(new Error(built.error));
    }
    payload = built.payload;
  }

  const integrated = await client.processNewsBatchToLesson(payload);
  return formatIntegrateSuccess(
    mode,
    draftOutcome,
    integrated,
    agentDraftCheck.warnings
  );
}

async function executeDistillNews(
  client: CgentGatewayClient,
  input: DistillNewsInput
): Promise<ReturnType<typeof toToolText> | ReturnType<typeof toToolError>> {
  if (input.action === "match") {
    return executeMatchNews(client, input.newsItemIds, input.matchMode);
  }
  if (input.action === "triage") {
    return executeTriageNews(client, input.newsItemIds, input.triageAction);
  }
  return executeIntegrateNewsBatch(client, input, input.action);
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
  statements: z
    .array(DistillStatementInputSchema)
    .min(1)
    .max(14)
    .optional()
    .describe(
      "Optional statements (with statementId S1..Sn linked by Agent-authored draft blocks); omit to auto-load NewsItem takeaways"
    ),
});

const DistillDraftSectionSchema = z.object({
  placement: z.enum(["existing_h2", "replace_h2", "new_h2"]),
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
  registerNewsAgentTools(server, getClient);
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
        ttl: z
          .enum(MEMORY_TTL_PRESETS)
          .optional()
          .describe(
            "Optional auto-expiration preset (1h | 24h | 7d | 30d | none to clear expiry)"
          ),
        validTo: z
          .string()
          .max(64)
          .nullable()
          .optional()
          .describe(
            "Optional explicit ISO-8601 expiration timestamp (or null to clear expiry)"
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
        "Enqueue an external article, changelog, or documentation URL into the Owner's CGent /news inbox (saving personalNote and up to 5 lowercase tags) for background extraction and Lesson matching. Agent-Authored capture (ADR-0035, 0 server LLM tokens): read the page yourself and pass tldr + detailed takeaways written per cgent://contracts/editorial; the worker then only snapshots the page. Without them the worker summarizes with its own LLM. A duplicate URL keeps its existing summary.",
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
        tldr: z
          .string()
          .trim()
          .min(10)
          .max(400)
          .optional()
          .describe(
            "Agent-Authored TL;DR (10..400 chars); send together with takeaways"
          ),
        takeaways: z
          .array(z.string().trim().min(5).max(320))
          .min(1)
          .max(20)
          .optional()
          .describe(
            "Agent-Authored takeaways (1..20 items, 5..320 chars each); send together with tldr"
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
      title: "Match, Triage, or Distill CGent News into Lesson",
      description:
        "Match /news items against existing Lessons using 0-LLM vector/keyword search (action='match'), triage items (action='triage'), or distill ready NewsItem(s) into a Lesson (/api/news/process-batch) using Agent-authored draft JSON (0 server LLM tokens, supporting existing_h2 | replace_h2 | new_h2 and 1 News -> N Lessons) with statement-level Provenance and R2 snapshot.",
      inputSchema: {
        action: z
          .enum(DISTILL_ACTIONS)
          .describe(
            "Operation: match | triage | create_lesson | append_to_lesson"
          ),
        newsItemIds: z
          .array(z.string().min(1).max(128))
          .min(1)
          .max(50)
          .optional()
          .describe("Target NewsItem IDs when action='match' or 'triage'"),
        matchMode: z
          .enum(MATCH_MODES)
          .optional()
          .default("cbot")
          .describe(
            "Match engine when action='match': 'keyword' uses fast 0-LLM DB lookup (recommended when Coding Agent judges semantic fit itself); 'cbot' calls Cbot Linking Advisor"
          ),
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
            "Ready NewsItem sources; map statementId (S1..Sn) in draft.sections blocks or omit for auto raw takeaways"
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
            "Agent-authored H2 sections/blocks (0 backend LLM tokens, supports existing_h2 | replace_h2 | new_h2, validated against cgent://contracts/editorial); recommended for evergreen Lessons"
          ),
        useCbotDraft: z
          .boolean()
          .optional()
          .default(false)
          .describe(
            "Legacy opt-in (defaults false under Read/Write Separation); when true and draft is omitted, requests server /api/news/draft-lesson if server allows"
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
