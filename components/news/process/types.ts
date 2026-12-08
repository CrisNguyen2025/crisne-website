import type { NewsItemDto, NewsSourceDto } from "@/lib/news/schemas";
import type { DraftSectionInput } from "@/lib/provenance/lesson-merge";
import type {
  KnowledgeRelationType,
  MatchLessonCandidateDto,
  MatchLessonsResponseDto,
} from "@/lib/provenance/relations";
import {
  type DraftMeta,
  MAX_BATCH_SOURCES,
  MAX_COMPACT_SUMMARY_LENGTH,
  MAX_STATEMENTS_PER_BATCH,
  MAX_STATEMENTS_PER_INTEGRATION,
  type ProcessBatchRequest,
  type RelatedLessonLinkInput,
} from "@/lib/provenance/schemas";
import type { StatementDraft } from "@/lib/provenance/statement-dedupe";
import type { LessonStatus } from "@/lib/roadmap/status";

export type ProcessStep = "shortlist" | "archive" | "synthesize";
export type TargetMode = ProcessBatchRequest["mode"];

export interface TopicClusterPill {
  slug: string;
  title: string;
  itemIds: string[];
  isNewGroup?: boolean;
  isReferenceOnly?: boolean;
}

export interface ClusterGroupCard extends TopicClusterPill {
  subtitle: string;
  items: NewsItemDto[];
  readyIds: string[];
}

export const STEP_META: Record<ProcessStep, { title: string; badge: string }> = {
  shortlist: { title: "Process tuần", badge: "Bước 1/2" },
  archive: { title: "Lưu trữ nhanh", badge: "Lưu trữ" },
  synthesize: { title: "Tổng hợp & Nén (0 LLM)", badge: "Bước 2/2" },
};

export interface CgentDistillPromptParams {
  items: NewsItemDto[];
  sources?: NewsSourceDto[];
  matchByItemId?: Record<string, MatchLessonsResponseDto>;
  mode?: TargetMode;
  topicSlug?: string;
  newTopicTitle?: string;
  section?: string;
  title?: string;
  lessonId?: string;
  lessonTitle?: string;
}

function buildDistillInstructionHeader(params: CgentDistillPromptParams): string {
  const count = params.items.length;
  if (params.mode === "append_to_lesson" && params.lessonId) {
    const label = params.lessonTitle?.trim() || params.lessonId;
    const topicPart = params.topicSlug?.trim() ? `, topic="${params.topicSlug.trim()}"` : "";
    return `cgent chưng cất ${count} tin sau vào Lesson "${label}" (lessonId=${params.lessonId}${topicPart}; dùng replace_h2 nếu cần cập nhật mục cũ theo cgent://contracts/editorial):`;
  }
  const targetTopic = params.newTopicTitle?.trim() || params.topicSlug?.trim();
  if (params.mode === "create_lesson" && targetTopic) {
    const secPart = params.section?.trim() ? `, section="${params.section.trim()}"` : "";
    const titlePart = params.title?.trim() ? `, title="${params.title.trim()}"` : "";
    return `cgent chưng cất ${count} tin sau thành Lesson mới (topic="${targetTopic}"${secPart}${titlePart}; tuân thủ cgent://contracts/editorial):`;
  }
  return `cgent chưng cất ${count} tin đã lưu sau vào CGent Lesson (đối chiếu Topic/Lesson, hỗ trợ replace_h2 và 1 News -> N Lessons theo cgent://contracts/editorial):`;
}

export function buildCgentDistillPrompt(params: CgentDistillPromptParams): string {
  if (params.items.length === 0) return "";
  const sourceTopicById = new Map(
    (params.sources ?? []).map((s) => [s.id, s.defaultTopicSlug?.trim() ?? ""])
  );
  const header = buildDistillInstructionHeader(params);
  const lines = params.items.map((item) => {
    const matchedTopic = params.matchByItemId?.[item.id]?.suggestedTopicSlug?.trim() ?? "";
    const sourceTopic = item.sourceId ? (sourceTopicById.get(item.sourceId) ?? "") : "";
    const topicHint = matchedTopic || sourceTopic;
    const meta = [item.domain, topicHint ? `topic:${topicHint}` : ""].filter(Boolean).join(", ");
    return `- [id=${item.id}] ${item.title} (${meta})`;
  });
  return `${header}\n${lines.join("\n")}`;
}

export function resolveDefaultTopicFromSources(
  selectedItems: NewsItemDto[],
  sources: NewsSourceDto[]
): string {
  const bySourceId = new Map(sources.map((s) => [s.id, s.defaultTopicSlug?.trim() ?? ""]));
  const counts = new Map<string, number>();
  for (const item of selectedItems) {
    const slug = item.sourceId ? bySourceId.get(item.sourceId) : "";
    if (!slug) continue;
    counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  let bestSlug = "";
  let bestCount = 0;
  for (const [slug, count] of counts) {
    if (count > bestCount) {
      bestSlug = slug;
      bestCount = count;
    }
  }
  return bestSlug;
}

export function getMatchPriorityRank(
  item: NewsItemDto,
  match: MatchLessonsResponseDto | undefined
): number {
  if (item.ingestStatus !== "ready") return 5;
  if (match?.matches[0]?.versionUpdateHint || match?.recommendedAction === "append_update") {
    return 0;
  }
  if (match?.matches[0]?.duplicateWarning || match?.recommendedAction === "append_existing") {
    return 1;
  }
  if (match?.suggestedTopicSlug || (match?.matches.length ?? 0) > 0) return 2;
  if (match?.suggestedNewGroup) return 3;
  return 4;
}

export function sortSavedItemsByAbotPriority(
  savedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): NewsItemDto[] {
  if (Object.keys(matchByItemId).length === 0) return savedItems;
  return [...savedItems].sort(
    (a, b) =>
      getMatchPriorityRank(a, matchByItemId[a.id]) -
      getMatchPriorityRank(b, matchByItemId[b.id])
  );
}

export function pickAutoCheckedAbotIds(
  savedItems: NewsItemDto[],
  mergedMatches: Record<string, MatchLessonsResponseDto>
): string[] {
  const prioritized = sortSavedItemsByAbotPriority(savedItems, mergedMatches);
  const byTopicSlug = new Map<string, string[]>();
  for (const item of prioritized) {
    if (item.ingestStatus !== "ready") continue;
    const slug = mergedMatches[item.id]?.suggestedTopicSlug;
    if (!slug) continue;
    const list = byTopicSlug.get(slug) ?? [];
    list.push(item.id);
    byTopicSlug.set(slug, list);
  }
  if (byTopicSlug.size === 0) return [];

  let bestCluster: string[] = [];
  for (const ids of byTopicSlug.values()) {
    if (ids.length > bestCluster.length) {
      bestCluster = ids;
    }
  }
  return bestCluster.slice(0, MAX_BATCH_SOURCES);
}

export function buildClusterPills(
  savedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): TopicClusterPill[] {
  const bySlug = new Map<string, TopicClusterPill>();
  const newGroups = new Map<string, TopicClusterPill>();
  const referenceIds: string[] = [];
  for (const item of savedItems) {
    const match = matchByItemId[item.id];
    if (!match) continue;
    const slug = match.suggestedTopicSlug;
    if (slug) {
      const existing = bySlug.get(slug) ?? {
        slug,
        title: match.suggestedTopicTitle || slug,
        itemIds: [],
      };
      existing.itemIds.push(item.id);
      bySlug.set(slug, existing);
      continue;
    }
    const newGroup = match.suggestedNewGroup;
    if (newGroup) {
      const existingNew = newGroups.get(newGroup.groupKey) ?? {
        slug: newGroup.groupKey,
        title: `Mới: ${newGroup.groupLabel}`,
        itemIds: [],
        isNewGroup: true,
      };
      existingNew.itemIds.push(item.id);
      newGroups.set(newGroup.groupKey, existingNew);
      continue;
    }
    referenceIds.push(item.id);
  }
  const pills = [...bySlug.values(), ...newGroups.values()];
  if (referenceIds.length > 0) {
    pills.push({
      slug: "__reference_only__",
      title: "Tham khảo / Ngoài K-Hub",
      itemIds: referenceIds,
      isReferenceOnly: true,
    });
  }
  return pills;
}

export function buildClusterCards(
  orderedSavedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): ClusterGroupCard[] {
  const byKey = new Map<string, ClusterGroupCard>();
  const orderedKeys: string[] = [];

  const upsertCard = (
    key: string,
    factory: () => ClusterGroupCard,
    item: NewsItemDto
  ) => {
    let card = byKey.get(key);
    if (!card) {
      card = factory();
      byKey.set(key, card);
      orderedKeys.push(key);
    }
    card.items.push(item);
    card.itemIds.push(item.id);
    if (item.ingestStatus === "ready") {
      card.readyIds.push(item.id);
    }
  };

  for (const item of orderedSavedItems) {
    const match = matchByItemId[item.id];
    if (match?.suggestedTopicSlug) {
      const slug = match.suggestedTopicSlug;
      upsertCard(
        `topic:${slug}`,
        () => ({
          slug,
          title: match.suggestedTopicTitle || slug,
          subtitle: "Cụm đề xuất · Topic có sẵn",
          itemIds: [],
          items: [],
          readyIds: [],
        }),
        item
      );
      continue;
    }
    if (match?.suggestedNewGroup) {
      const group = match.suggestedNewGroup;
      upsertCard(
        `new:${group.groupKey}`,
        () => ({
          slug: group.groupKey,
          title: `Mới: ${group.groupLabel}`,
          subtitle:
            group.kind === "new_section"
              ? "Cụm đề xuất · Section mới"
              : "Cụm đề xuất · Topic mới",
          itemIds: [],
          items: [],
          readyIds: [],
          isNewGroup: true,
        }),
        item
      );
      continue;
    }
    upsertCard(
      "__reference_only__",
      () => ({
        slug: "__reference_only__",
        title: "Tham khảo / Ngoài K-Hub",
        subtitle: "Phù hợp nén Lưu trữ nhanh",
        itemIds: [],
        items: [],
        readyIds: [],
        isReferenceOnly: true,
      }),
      item
    );
  }

  return orderedKeys.map((key) => byKey.get(key)!);
}

export function buildUniqueRelatedCandidates(
  selectedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): MatchLessonCandidateDto[] {
  const seen = new Set<string>();
  const candidates: MatchLessonCandidateDto[] = [];
  for (const item of selectedItems) {
    const matches = matchByItemId[item.id]?.matches ?? [];
    for (const candidate of matches) {
      if (seen.has(candidate.lessonId)) continue;
      seen.add(candidate.lessonId);
      candidates.push(candidate);
      if (candidates.length >= 8) return candidates;
    }
  }
  return candidates;
}

export function resolveDefaultCompactSummary(item: NewsItemDto): string {
  return (item.compactSummary?.trim() || item.tldr?.trim() || item.title.trim()).slice(
    0,
    MAX_COMPACT_SUMMARY_LENGTH
  );
}

export function buildSynthesizeSources(
  selectedItems: NewsItemDto[],
  draftsByItemId: Record<string, StatementDraft[]>,
  compactByItemId: Record<string, string>,
  includeStatementIds = false
) {
  let statementCounter = 0;
  return selectedItems
    .map((item) => {
      const picked = (draftsByItemId[item.id] ?? []).filter(
        (d) => d.isSelected && d.text.trim()
      );
      return {
        newsItemId: item.id,
        compactSummary: (compactByItemId[item.id] ?? resolveDefaultCompactSummary(item)).trim(),
        statements: picked.map((d) => {
          statementCounter += 1;
          return {
            ...(includeStatementIds ? { statementId: `S${statementCounter}` } : {}),
            text: d.text.trim(),
            excerpt: d.original,
            authorType:
              d.text.trim() === d.original
                ? ("ai_generated" as const)
                : ("ai_assisted" as const),
          };
        }),
      };
    })
    .filter((src) => src.statements.length > 0);
}

export function buildSynthesizeRequest(params: {
  mode: TargetMode;
  topicMode: "existing" | "new_topic";
  topicSlug: string;
  newTopicTitle: string;
  section: string;
  title: string;
  status: LessonStatus;
  lessonId: string;
  relatedLessons: RelatedLessonLinkInput[];
  sources: ReturnType<typeof buildSynthesizeSources>;
  draft?: { sections: DraftSectionInput[] };
  draftMeta?: DraftMeta;
}): ProcessBatchRequest {
  const relatesIds = params.relatedLessons
    .filter((link) => link.type === "relates")
    .map((link) => link.lessonId);
  const relationPatch: {
    relatedLessonIds?: string[];
    relatedLessons?: Array<{ lessonId: string; type: KnowledgeRelationType }>;
  } = {};
  if (relatesIds.length > 0) {
    relationPatch.relatedLessonIds = relatesIds;
  }
  if (params.relatedLessons.length > 0) {
    relationPatch.relatedLessons = params.relatedLessons;
  }

  const draftPatch = params.draft
    ? {
        draft: params.draft,
        ...(params.draftMeta ? { draftMeta: params.draftMeta } : {}),
      }
    : {};
  if (params.mode === "create_lesson") {
    const topicTarget =
      params.topicMode === "new_topic"
        ? { newTopicTitle: params.newTopicTitle.trim() }
        : { roadmapSlug: params.topicSlug };
    return {
      mode: "create_lesson",
      ...topicTarget,
      section: params.section.trim() || null,
      title: params.title.trim(),
      status: params.status,
      sources: params.sources,
      ...relationPatch,
      ...draftPatch,
    };
  }
  return {
    mode: "append_to_lesson",
    lessonId: params.lessonId,
    sources: params.sources,
    ...relationPatch,
    ...draftPatch,
  };
}

export function findZeroStatementItems(
  selectedItems: NewsItemDto[],
  draftsByItemId: Record<string, StatementDraft[]>
): NewsItemDto[] {
  return selectedItems.filter(
    (item) => !(draftsByItemId[item.id] ?? []).some((d) => d.isSelected && d.text.trim())
  );
}

export function validateSynthesisForm(params: {
  mode: TargetMode;
  topicMode: "existing" | "new_topic";
  topicSlug: string;
  newTopicTitle: string;
  title: string;
  lessonId: string;
  selectedCount: number;
  sources: ReturnType<typeof buildSynthesizeSources>;
}): string | null {
  if (params.mode === "create_lesson" && params.topicMode === "new_topic") {
    if (!params.newTopicTitle.trim()) return "Hãy nhập tên Topic mới trước khi chốt.";
  } else if (!params.topicSlug) {
    return "Hãy chọn Topic đích trước khi chốt.";
  }
  if (params.mode === "create_lesson" && !params.title.trim()) {
    return "Hãy nhập tiêu đề cho Lesson mới.";
  }
  if (params.mode === "append_to_lesson" && !params.lessonId) {
    return "Hãy chọn Lesson đích để nối thêm ý.";
  }
  if (params.selectedCount > MAX_BATCH_SOURCES) {
    return `Chỉ gom tối đa ${MAX_BATCH_SOURCES} bài vào 1 Lesson mỗi lượt.`;
  }
  if (params.sources.length === 0) {
    return "Chọn ít nhất 1 ý để đưa vào Lesson.";
  }
  if (params.sources.some((s) => s.statements.length > MAX_STATEMENTS_PER_INTEGRATION)) {
    return `Mỗi bài nguồn chọn tối đa ${MAX_STATEMENTS_PER_INTEGRATION} ý trong 1 lượt tổng hợp.`;
  }
  const totalStatements = params.sources.reduce((sum, s) => sum + s.statements.length, 0);
  if (totalStatements > MAX_STATEMENTS_PER_BATCH) {
    return `Tối đa ${MAX_STATEMENTS_PER_BATCH} ý mỗi lần tổng hợp Lesson (đang chọn ${totalStatements}).`;
  }
  return null;
}
