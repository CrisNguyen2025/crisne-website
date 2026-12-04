"use client";

import React, { useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { NewsItemDto, NewsSourceDto } from "@/lib/news/schemas";
import type { MatchLessonCandidateDto, MatchLessonsResponseDto } from "@/lib/provenance/relations";
import {
  MAX_BATCH_SOURCES,
  MAX_COMPACT_SUMMARY_LENGTH,
  MAX_STATEMENTS_PER_BATCH,
  type DraftMeta,
  type ProcessBatchRequest,
} from "@/lib/provenance/schemas";
import type { DraftSectionInput } from "@/lib/provenance/lesson-merge";
import { formatFriendlyTime } from "@/lib/roadmap/date-utils";
import { markRoadmapRefreshPending } from "@/lib/roadmap/pending-write";
import { LESSON_STATUSES, type LessonStatus } from "@/lib/roadmap/status";
import type { ChecklistItem, RoadmapMeta } from "@/lib/roadmap/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { STATUS_ICON } from "@/components/roadmap/LessonStatus";
import {
  ROADMAP_INPUT_CLASS,
  ROADMAP_MODAL_TITLE_CLASS,
  RoadmapFieldLabel,
} from "@/components/roadmap/RoadmapFormPrimitives";
import { SectionField } from "@/components/roadmap/SectionField";
import * as newsService from "@/logic/news/newsService";
import * as roadmapService from "@/logic/roadmap/roadmapService";
import {
  deriveLessonTitle,
  pickMajorityTarget,
  prepareBatchStatementDrafts,
} from "@/lib/provenance/statement-dedupe";
import {
  LESSON_STATUS_ACTIVE_PILL_CLASS,
  LESSON_STATUS_DISPLAY,
  type StatementDraft,
  StatementDraftCard,
} from "./LessonIntegrationFields";
import {
  type DraftChangePayload,
  type DraftSkippedItem,
  LessonDraftPreview,
} from "./LessonDraftPreview";

type ProcessStep = "shortlist" | "archive" | "synthesize" | "draft";
type TargetMode = ProcessBatchRequest["mode"];

interface ProcessNewsSheetProps {
  open: boolean;
  items: NewsItemDto[];
  sources?: NewsSourceDto[];
  /** Items pre-selected when the sheet opens (reader long-press shortcut) */
  initialItemIds?: string[];
  /** Step to open on; "synthesize" needs initialItemIds that are saved and ready, otherwise it falls back to the shortlist */
  initialStep?: "shortlist" | "synthesize";
  onClose: () => void;
  onDeleteItem: (item: NewsItemDto) => Promise<void>;
  onCompleted: (result: {
    archivedIds: string[];
    viewAfter?: "savedArchived";
    message: string;
  }) => void;
}

function resolveDefaultTopicFromSources(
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

interface TopicClusterPill {
  slug: string;
  title: string;
  itemIds: string[];
  isNewGroup?: boolean;
  isReferenceOnly?: boolean;
}

function getMatchPriorityRank(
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

function sortSavedItemsByAbotPriority(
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

function pickAutoCheckedAbotIds(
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

function buildClusterPills(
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

function buildUniqueRelatedCandidates(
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

function resolveDefaultCompactSummary(item: NewsItemDto): string {
  return (item.compactSummary?.trim() || item.tldr?.trim() || item.title.trim()).slice(
    0,
    MAX_COMPACT_SUMMARY_LENGTH
  );
}

function renderAbotSuggestionBadge(
  match: MatchLessonsResponseDto | undefined,
  tags: string[] = []
) {
  if (!match) return null;
  const topCandidate = match.matches[0];
  const formattedTags = tags
    .slice(0, 2)
    .map((t) => "#" + t)
    .join(" ");
  const tagHint = formattedTags ? ` · ${formattedTags}` : "";
  const confidenceHint =
    typeof match.confidence === "number" && match.confidence > 0
      ? ` · ${Math.round(match.confidence * 100)}%`
      : "";
  if (topCandidate?.versionUpdateHint || match.recommendedAction === "append_update") {
    return (
      <span className="mt-1 inline-flex items-center rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-learning)]">
        Cập nhật: {topCandidate?.title ?? match.suggestedTopicTitle ?? "Lesson"}
        {tagHint}
      </span>
    );
  }
  if (topCandidate?.duplicateWarning || match.recommendedAction === "append_existing") {
    return (
      <span className="mt-1 inline-flex items-center rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-learning)]">
        Nối trùng: {topCandidate?.title ?? match.suggestedTopicTitle ?? "Lesson"}
        {tagHint}
      </span>
    );
  }
  if (match.suggestedTopicSlug) {
    const label = [
      match.suggestedTopicTitle || match.suggestedTopicSlug,
      match.suggestedSection,
    ]
      .filter(Boolean)
      .join(" › ");
    return (
      <span className="mt-1 inline-flex items-center rounded-full bg-[var(--editorial-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--editorial-accent)]">
        → {label}
        {confidenceHint}
        {tagHint}
      </span>
    );
  }
  if (match.suggestedNewGroup) {
    const group = match.suggestedNewGroup;
    const prefix = group.kind === "new_section" ? "Section mới" : "Topic mới";
    return (
      <span className="mt-1 inline-flex items-center rounded-full bg-[var(--status-target-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-target)]">
        {prefix}: {group.groupLabel}
        {tagHint}
      </span>
    );
  }
  return (
    <span className="mt-1 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
      Tham khảo / Ngoài K-Hub{tagHint}
    </span>
  );
}

const STEP_META: Record<ProcessStep, { title: string; badge: string }> = {
  shortlist: { title: "Process tuần", badge: "Bước 1/3" },
  archive: { title: "Lưu trữ nhanh", badge: "Lưu trữ" },
  synthesize: { title: "Tổng hợp & Nén", badge: "Bước 2/3" },
  draft: { title: "Bản nháp", badge: "Bước 3/3" },
};

function buildSynthesizeSources(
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

function buildSynthesizeRequest(params: {
  mode: TargetMode;
  topicMode: "existing" | "new_topic";
  topicSlug: string;
  newTopicTitle: string;
  section: string;
  title: string;
  status: LessonStatus;
  lessonId: string;
  relatedLessonIds: string[];
  sources: ReturnType<typeof buildSynthesizeSources>;
  draft?: { sections: DraftSectionInput[] };
  draftMeta?: DraftMeta;
}): ProcessBatchRequest {
  const relationPatch =
    params.relatedLessonIds.length > 0 ? { relatedLessonIds: params.relatedLessonIds } : {};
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

function validateSynthesisForm(params: {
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
  const totalStatements = params.sources.reduce((sum, s) => sum + s.statements.length, 0);
  if (totalStatements > MAX_STATEMENTS_PER_BATCH) {
    return `Tối đa ${MAX_STATEMENTS_PER_BATCH} ý mỗi lần tổng hợp Lesson (đang chọn ${totalStatements}).`;
  }
  return null;
}

function ProcessErrorBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss: () => void;
}) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex shrink-0 items-start gap-2.5 border-b border-destructive/20 bg-destructive/10 px-4 py-2.5 text-destructive sm:px-5"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-xs font-medium leading-relaxed [overflow-wrap:anywhere]">
        {message}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={onDismiss}
        aria-label="Đóng thông báo lỗi"
        className="size-6 shrink-0 rounded-full text-destructive/80 hover:bg-destructive/15 hover:text-destructive cursor-pointer"
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}

interface ShortlistToolbarProps {
  savedCount: number;
  allSelected: boolean;
  isMatching: boolean;
  clusterPills: TopicClusterPill[];
  onSuggest: () => void;
  onToggleAll: () => void;
  onSelectCluster: (ids: string[]) => void;
}

function getClusterPillClass(cluster: TopicClusterPill): string {
  if (cluster.isReferenceOnly) {
    return "border border-border bg-muted text-muted-foreground";
  }
  if (cluster.isNewGroup) {
    return "border border-dashed border-[var(--status-target-border)] bg-[var(--status-target-bg)] text-[var(--status-target)]";
  }
  return "bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)]";
}

function ShortlistToolbar({
  savedCount,
  allSelected,
  isMatching,
  clusterPills,
  onSuggest,
  onToggleAll,
  onSelectCluster,
}: ShortlistToolbarProps) {
  return (
    <div className="shrink-0 space-y-2 border-b border-border bg-muted/40 px-4 py-2.5 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isMatching || savedCount === 0}
          onClick={onSuggest}
          className="h-8 gap-1.5 rounded-full border-[var(--editorial-accent)]/30 bg-card px-3 text-xs font-medium text-[var(--editorial-accent)] hover:bg-[var(--editorial-accent-soft)] cursor-pointer"
        >
          {isMatching ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="size-3.5" aria-hidden="true" />
          )}
          <span>{isMatching ? "Abot đang gom..." : "Abot gợi ý nhóm"}</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={savedCount === 0}
          onClick={onToggleAll}
          className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
        >
          {allSelected ? "Bỏ chọn hết" : `Chọn hết (${savedCount})`}
        </Button>
      </div>

      {clusterPills.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {clusterPills.map((cluster) => (
            <Button
              key={cluster.slug}
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onSelectCluster(cluster.itemIds)}
              className={cn(
                "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium hover:opacity-85 cursor-pointer",
                getClusterPillClass(cluster)
              )}
            >
              + {cluster.title} ({cluster.itemIds.length})
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

interface ShortlistStepProps {
  savedItems: NewsItemDto[];
  validSelectedIds: string[];
  matchByItemId: Record<string, MatchLessonsResponseDto>;
  confirmDeleteId: string | null;
  deletingRowId: string | null;
  onToggleItem: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onDeleteRow: (item: NewsItemDto) => void;
}

function ShortlistStep({
  savedItems,
  validSelectedIds,
  matchByItemId,
  confirmDeleteId,
  deletingRowId,
  onToggleItem,
  onConfirmDelete,
  onDeleteRow,
}: ShortlistStepProps) {
  if (savedItems.length === 0) {
    return (
      <div className="px-4 py-12 text-center text-sm text-muted-foreground">
        Không còn bài nào trong Đã lưu.
      </div>
    );
  }
  return (
    <div className="divide-y divide-border">
      {savedItems.map((item) => {
        const isChecked = validSelectedIds.includes(item.id);
        const isConfirmDel = confirmDeleteId === item.id;
        const isDeletingRow = deletingRowId === item.id;
        const isNotReady = item.ingestStatus !== "ready";

        return (
          <div
            key={item.id}
            className={cn(
              "flex items-start gap-2.5 px-4 py-3 transition-colors sm:px-5",
              isChecked ? "bg-[var(--editorial-accent-soft)]" : "bg-card"
            )}
          >
            <label className="flex min-w-0 flex-1 items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => onToggleItem(item.id)}
                aria-label={`Chọn ${item.title}`}
                className="mt-1 size-5 shrink-0 rounded border-input accent-[var(--editorial-accent)] cursor-pointer"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="truncate">{item.domain}</span>
                  <span>· {formatFriendlyTime(item.publishedAt ?? item.createdAt)}</span>
                  {isNotReady && (
                    <span className="rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-learning)]">
                      Chưa tóm tắt xong
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-sm font-medium leading-snug text-foreground [overflow-wrap:anywhere]">
                  {item.title}
                </p>
                {renderAbotSuggestionBadge(matchByItemId[item.id], item.tags)}
              </div>
            </label>

            {isConfirmDel ? (
              <Button
                type="button"
                variant="destructive"
                size="xs"
                disabled={isDeletingRow}
                onClick={() => onDeleteRow(item)}
                className="h-8 shrink-0 rounded-full bg-destructive px-2.5 text-xs font-semibold text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground cursor-pointer"
              >
                {isDeletingRow ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  "Xoá?"
                )}
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={Boolean(deletingRowId)}
                onClick={() => onConfirmDelete(item.id)}
                aria-label={`Xoá ${item.title}`}
                className="shrink-0 rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface ArchiveStepProps {
  selectedItems: NewsItemDto[];
  compactByItemId: Record<string, string>;
  onUpdateCompact: (itemId: string, value: string) => void;
}

function ArchiveStep({ selectedItems, compactByItemId, onUpdateCompact }: ArchiveStepProps) {
  return (
    <div className="space-y-3 px-4 py-4 sm:px-5">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Nén {selectedItems.length} bài tham khảo thành bản Compact đưa sang{" "}
        <strong>Lưu trữ</strong> (không tạo Lesson hay relates).
      </p>
      {selectedItems.map((item) => {
        const value = compactByItemId[item.id] ?? resolveDefaultCompactSummary(item);
        return (
          <div key={item.id} className="space-y-1.5 rounded-2xl border border-border bg-muted/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="line-clamp-1 text-xs font-semibold text-foreground">{item.title}</p>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {value.length}/{MAX_COMPACT_SUMMARY_LENGTH}
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={MAX_COMPACT_SUMMARY_LENGTH}
              aria-label={`Tóm tắt lưu trữ cho ${item.title}`}
              value={value}
              onChange={(e) => onUpdateCompact(item.id, e.target.value)}
              className="w-full rounded-xl border border-input bg-card p-2 text-sm leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-xs"
            />
          </div>
        );
      })}
    </div>
  );
}

interface SynthesizeStepProps {
  topicFieldId: string;
  titleFieldId: string;
  lessonFieldId: string;
  mode: TargetMode;
  topicMode: "existing" | "new_topic";
  topicSlug: string;
  newTopicTitle: string;
  topics: RoadmapMeta[];
  section: string;
  sections: string[];
  title: string;
  status: LessonStatus;
  lessonId: string;
  lessons: ChecklistItem[];
  isLoadingTopics: boolean;
  isLoadingOutline: boolean;
  selectedItems: NewsItemDto[];
  draftsByItemId: Record<string, StatementDraft[]>;
  autoFilteredCount: number;
  totalSelectedStatements: number;
  relatedCandidates: MatchLessonCandidateDto[];
  relatedLessonIds: string[];
  compactByItemId: Record<string, string>;
  showFieldErrors: boolean;
  onModeChange: (mode: TargetMode) => void;
  onTopicModeChange: (mode: "existing" | "new_topic") => void;
  onTopicChange: (slug: string) => void;
  onNewTopicTitleChange: (title: string) => void;
  onSectionChange: (val: string) => void;
  onTitleChange: (val: string) => void;
  onStatusChange: (val: LessonStatus) => void;
  onLessonChange: (id: string) => void;
  onUpdateDraft: (itemId: string, index: number, patch: Partial<StatementDraft>) => void;
  onToggleRelated: (lessonId: string) => void;
  onQuickSelectLesson: (candidate: MatchLessonCandidateDto) => void;
  onUpdateCompact: (itemId: string, val: string) => void;
}

function SynthesizeStep({
  topicFieldId,
  titleFieldId,
  lessonFieldId,
  mode,
  topicMode,
  topicSlug,
  newTopicTitle,
  topics,
  section,
  sections,
  title,
  status,
  lessonId,
  lessons,
  isLoadingTopics,
  isLoadingOutline,
  selectedItems,
  draftsByItemId,
  autoFilteredCount,
  totalSelectedStatements,
  relatedCandidates,
  relatedLessonIds,
  compactByItemId,
  showFieldErrors,
  onModeChange,
  onTopicModeChange,
  onTopicChange,
  onNewTopicTitleChange,
  onSectionChange,
  onTitleChange,
  onStatusChange,
  onLessonChange,
  onUpdateDraft,
  onToggleRelated,
  onQuickSelectLesson,
  onUpdateCompact,
}: SynthesizeStepProps) {
  const isCreatingTopic = mode === "create_lesson" && topicMode === "new_topic";
  const isTopicInvalid = showFieldErrors && (isCreatingTopic ? !newTopicTitle.trim() : !topicSlug);
  const topicLessonHints = (
    topicSlug ? relatedCandidates.filter((c) => c.topicSlug === topicSlug) : relatedCandidates
  ).slice(0, 3);
  const isTitleInvalid = showFieldErrors && !title.trim();
  const isLessonInvalid = showFieldErrors && !lessonId;
  const isStatementsInvalid =
    totalSelectedStatements > MAX_STATEMENTS_PER_BATCH ||
    (showFieldErrors && totalSelectedStatements === 0);

  return (
    <div className="space-y-5 px-4 py-4 sm:px-5">
      <section className="space-y-3 rounded-2xl border border-border bg-muted/30 p-3.5 sm:p-4">
        <div
          className="grid grid-cols-2 gap-1 rounded-full border border-border bg-muted/70 p-1"
          role="radiogroup"
          aria-label="Cách đưa vào"
        >
          {(["create_lesson", "append_to_lesson"] as const).map((value) => {
            const isActive = mode === value;
            return (
              <Button
                key={value}
                type="button"
                variant="ghost"
                size="sm"
                role="radio"
                aria-checked={isActive}
                onClick={() => onModeChange(value)}
                className={cn(
                  "h-8 w-full justify-center rounded-full px-3 text-xs sm:text-sm cursor-pointer",
                  isActive
                    ? "bg-primary font-medium text-primary-foreground shadow-xs hover:bg-primary/95 hover:text-primary-foreground"
                    : "font-normal text-muted-foreground hover:bg-card/60 hover:text-foreground"
                )}
              >
                {value === "create_lesson" ? "Tạo Lesson mới" : "Nối Lesson cũ"}
              </Button>
            );
          })}
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <RoadmapFieldLabel
              htmlFor={topicFieldId}
              required
              trailing={
                mode === "create_lesson" ? (
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() =>
                      onTopicModeChange(isCreatingTopic ? "existing" : "new_topic")
                    }
                    className="h-auto p-0 text-xs font-medium text-[var(--editorial-accent)] cursor-pointer"
                  >
                    {isCreatingTopic ? "Chọn Topic có sẵn" : "+ Tạo Topic mới"}
                  </Button>
                ) : null
              }
            >
              Topic
            </RoadmapFieldLabel>
            {isCreatingTopic ? (
              <input
                id={topicFieldId}
                type="text"
                value={newTopicTitle}
                aria-invalid={isTopicInvalid}
                onChange={(e) => onNewTopicTitleChange(e.target.value)}
                placeholder="Nhập tên Topic mới…"
                className={cn(ROADMAP_INPUT_CLASS, "font-medium text-base sm:text-sm")}
              />
            ) : (
              <div className="relative">
                <select
                  id={topicFieldId}
                  value={topicSlug}
                  aria-invalid={isTopicInvalid}
                  onChange={(e) => onTopicChange(e.target.value)}
                  className={cn(
                    ROADMAP_INPUT_CLASS,
                    "appearance-none pr-9 text-base sm:text-sm cursor-pointer"
                  )}
                >
                  <option value="">Chọn Topic…</option>
                  {topics.map((topic) => (
                    <option key={topic.slug} value={topic.slug}>
                      {topic.title}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
            )}
          </div>

          {topicLessonHints.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                Gợi ý Lesson phù hợp (chạm để nối):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {topicLessonHints.map((cand) => {
                  const isActiveHint = mode === "append_to_lesson" && lessonId === cand.lessonId;
                  return (
                    <Button
                      key={cand.lessonId}
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onQuickSelectLesson(cand)}
                      className={cn(
                        "h-7 gap-1 rounded-full px-2.5 text-xs cursor-pointer",
                        isActiveHint
                          ? "border-[var(--editorial-accent)] bg-[var(--editorial-accent-soft)] font-semibold text-[var(--editorial-accent)]"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <span>Nối: {cand.title}</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          {mode === "create_lesson" ? (
            <>
              <SectionField value={section} onChange={onSectionChange} sections={sections} />

              <div className="space-y-1.5">
                <RoadmapFieldLabel htmlFor={titleFieldId} required>
                  Tiêu đề Lesson
                </RoadmapFieldLabel>
                <input
                  id={titleFieldId}
                  type="text"
                  value={title}
                  aria-invalid={isTitleInvalid}
                  onChange={(e) => onTitleChange(e.target.value)}
                  placeholder="Nhập tiêu đề bài học…"
                  className={cn(ROADMAP_INPUT_CLASS, "font-medium text-base sm:text-sm")}
                />
              </div>

              <div className="space-y-1.5">
                <RoadmapFieldLabel>Lesson Status</RoadmapFieldLabel>
                <div
                  role="radiogroup"
                  aria-label="Lesson Status"
                  className="flex flex-wrap gap-2"
                >
                  {LESSON_STATUSES.map((value) => {
                    const isSelectedStatus = status === value;
                    const StatusIcon = STATUS_ICON[value];
                    return (
                      <Button
                        key={value}
                        type="button"
                        variant="outline"
                        size="sm"
                        role="radio"
                        aria-checked={isSelectedStatus}
                        onClick={() => onStatusChange(value)}
                        className={cn(
                          "h-8 gap-1.5 rounded-full px-3 text-xs cursor-pointer",
                          isSelectedStatus
                            ? LESSON_STATUS_ACTIVE_PILL_CLASS[value]
                            : "border-border bg-background font-normal text-muted-foreground hover:bg-card hover:text-foreground"
                        )}
                      >
                        <StatusIcon className="size-3.5" aria-hidden />
                        <span>{LESSON_STATUS_DISPLAY[value]}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <RoadmapFieldLabel htmlFor={lessonFieldId} required>
                Lesson đích
              </RoadmapFieldLabel>
              <div className="relative">
                <select
                  id={lessonFieldId}
                  value={lessonId}
                  disabled={!topicSlug}
                  aria-invalid={isLessonInvalid}
                  onChange={(e) => onLessonChange(e.target.value)}
                  className={cn(
                    ROADMAP_INPUT_CLASS,
                    "appearance-none pr-9 text-base sm:text-sm cursor-pointer"
                  )}
                >
                  <option value="">Chọn Lesson…</option>
                  {lessons.map((lesson) => (
                    <option key={lesson.id} value={lesson.id}>
                      {lesson.title}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
            </div>
          )}

          {(isLoadingTopics || isLoadingOutline) && (
            <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>Đang tải dữ liệu Topic…</span>
            </p>
          )}
        </div>
      </section>

      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Ý sẽ đưa vào (giữ Provenance)
          </h3>
          <span
            className={cn(
              "text-xs font-medium tabular-nums",
              isStatementsInvalid ? "font-semibold text-destructive" : "text-muted-foreground"
            )}
          >
            {totalSelectedStatements}/{MAX_STATEMENTS_PER_BATCH}
          </span>
        </div>
        {autoFilteredCount > 0 && (
          <p className="rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
            Đã tự bỏ chọn {autoFilteredCount} ý trùng / ít giá trị giữa các bài nguồn.
          </p>
        )}

        {selectedItems.map((item) => {
          const itemDrafts = draftsByItemId[item.id] ?? [];
          return (
            <div
              key={item.id}
              className="space-y-2 rounded-2xl border border-border bg-card p-3"
            >
              <p className="line-clamp-1 text-xs font-semibold text-[var(--editorial-accent)]">
                Nguồn: {item.domain} · {item.title}
              </p>
              <ul className="space-y-2">
                {itemDrafts.map((draft, index) => (
                  <StatementDraftCard
                    key={index}
                    draft={draft}
                    index={index}
                    onUpdate={(idx, patch) => onUpdateDraft(item.id, idx, patch)}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      {relatedCandidates.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Gắn relates giữa Lesson (KnowledgeRelation)
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {relatedCandidates.map((cand) => {
              const active = relatedLessonIds.includes(cand.lessonId);
              return (
                <Button
                  key={cand.lessonId}
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => onToggleRelated(cand.lessonId)}
                  className={cn(
                    "h-8 gap-1 rounded-full px-3 text-xs cursor-pointer",
                    active
                      ? "border-[var(--editorial-accent)]/40 bg-[var(--editorial-accent-soft)] font-semibold text-[var(--editorial-accent)]"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {active && <Check className="size-3" aria-hidden="true" />}
                  <span>{cand.title}</span>
                </Button>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-2 pb-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Bản nén sang Lưu trữ (Compact 2–3 dòng)
        </h3>
        {selectedItems.map((item) => {
          const value = compactByItemId[item.id] ?? resolveDefaultCompactSummary(item);
          return (
            <div
              key={item.id}
              className="space-y-1.5 rounded-2xl border border-border bg-muted/30 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="line-clamp-1 text-xs font-medium text-foreground">{item.title}</p>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {value.length}/{MAX_COMPACT_SUMMARY_LENGTH}
                </span>
              </div>
              <textarea
                rows={2}
                maxLength={MAX_COMPACT_SUMMARY_LENGTH}
                aria-label={`Bản nén Compact cho ${item.title}`}
                value={value}
                onChange={(e) => onUpdateCompact(item.id, e.target.value)}
                className="w-full rounded-xl border border-input bg-card p-2 text-sm leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-xs"
              />
            </div>
          );
        })}
      </section>
    </div>
  );
}

function resolveShortlistHint(
  hasNonReadySelected: boolean,
  hasTooManyForLesson: boolean
): string | null {
  if (hasNonReadySelected) {
    return "Chỉ bài đã tóm tắt xong mới đưa vào Lesson (có thể Lưu trữ nhanh).";
  }
  if (hasTooManyForLesson) {
    return `Gom 1 Lesson tối đa ${MAX_BATCH_SOURCES} bài mỗi lượt (có thể bỏ bớt hoặc dùng Lưu trữ nhanh).`;
  }
  return null;
}

interface ProcessSheetFooterProps {
  step: ProcessStep;
  selectedCount: number;
  hasNonReadySelected: boolean;
  hasTooManyForLesson: boolean;
  isBusyRow: boolean;
  isSubmitting: boolean;
  isLoading: boolean;
  isDraftEmpty: boolean;
  onOpenArchive: () => void;
  onOpenSynthesize: () => void;
  onOpenDraft: () => void;
  onBackToShortlist: () => void;
  onBackToSynthesize: () => void;
  onConfirmArchive: () => void;
  onConfirmSynthesize: () => void;
}

function ProcessSheetFooter({
  step,
  selectedCount,
  hasNonReadySelected,
  hasTooManyForLesson,
  isBusyRow,
  isSubmitting,
  isLoading,
  isDraftEmpty,
  onOpenArchive,
  onOpenSynthesize,
  onOpenDraft,
  onBackToShortlist,
  onBackToSynthesize,
  onConfirmArchive,
  onConfirmSynthesize,
}: ProcessSheetFooterProps) {
  if (step === "shortlist") {
    const shortlistHint = resolveShortlistHint(hasNonReadySelected, hasTooManyForLesson);
    return (
      <footer className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={selectedCount === 0 || isBusyRow}
              onClick={onOpenArchive}
              className="h-10 w-full gap-1.5 rounded-full text-xs font-semibold cursor-pointer sm:h-9"
            >
              <Archive className="size-3.5" aria-hidden="true" />
              <span>Lưu trữ ({selectedCount})</span>
            </Button>
            <Button
              type="button"
              disabled={
                selectedCount === 0 || hasNonReadySelected || hasTooManyForLesson || isBusyRow
              }
              onClick={onOpenSynthesize}
              className="h-10 w-full gap-1.5 rounded-full text-xs font-semibold cursor-pointer sm:h-9"
            >
              <span>Vào Lesson ({selectedCount})</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          {shortlistHint && (
            <p className="text-center text-xs text-[var(--status-learning)]">{shortlistHint}</p>
          )}
        </div>
      </footer>
    );
  }
  if (step === "archive") {
    return (
      <footer className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={onBackToShortlist}
            className="h-10 w-full rounded-full text-xs font-semibold cursor-pointer sm:h-9"
          >
            Quay lại
          </Button>
          <Button
            type="button"
            disabled={isSubmitting || selectedCount === 0}
            onClick={onConfirmArchive}
            className="h-10 w-full gap-1.5 rounded-full text-xs font-semibold cursor-pointer sm:h-9"
          >
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            <span>Đẩy vào Lưu trữ</span>
          </Button>
        </div>
      </footer>
    );
  }
  if (step === "synthesize") {
    return (
      <footer className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={onBackToShortlist}
            className="h-10 w-full rounded-full text-xs font-semibold cursor-pointer sm:h-9"
          >
            Quay lại
          </Button>
          <Button
            type="button"
            disabled={isSubmitting}
            onClick={onOpenDraft}
            className="h-10 w-full gap-1.5 rounded-full text-xs font-semibold cursor-pointer sm:h-9"
          >
            <span>Xem bản nháp</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </footer>
    );
  }
  return (
    <footer className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
      <div className="grid grid-cols-2 gap-2.5">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onBackToSynthesize}
          className="h-10 w-full rounded-full text-xs font-semibold cursor-pointer sm:h-9"
        >
          Quay lại
        </Button>
        <Button
          type="button"
          disabled={isSubmitting || isLoading || isDraftEmpty}
          onClick={onConfirmSynthesize}
          className="h-10 w-full gap-1.5 rounded-full text-xs font-semibold cursor-pointer sm:h-9"
        >
          {isSubmitting ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="size-3.5" aria-hidden="true" />
          )}
          <span>Chốt → Lesson</span>
        </Button>
      </div>
    </footer>
  );
}

export function ProcessNewsSheet({
  open,
  items,
  sources = [],
  initialItemIds,
  initialStep = "shortlist",
  onClose,
  onDeleteItem,
  onCompleted,
}: ProcessNewsSheetProps) {
  const topicFieldId = useId();
  const titleFieldId = useId();
  const lessonFieldId = useId();
  const bodyScrollRef = useRef<HTMLDivElement>(null);

  const savedItems = useMemo(
    () =>
      items.filter(
        (item) => item.isSaved && item.reviewStatus !== "dismissed" && item.archivedAt === null
      ),
    [items]
  );

  // Starts closed so a sheet mounted already open still applies initialItemIds below
  const [prevOpen, setPrevOpen] = useState(false);
  const [step, setStep] = useState<ProcessStep>("shortlist");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingRowId, setDeletingRowId] = useState<string | null>(null);
  const [isMatching, setIsMatching] = useState(false);
  const [matchByItemId, setMatchByItemId] = useState<Record<string, MatchLessonsResponseDto>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [draftState, setDraftState] = useState<{
    mode: "draft" | "raw";
    rawReason?: "unavailable" | "invalid_draft" | "timeout";
    lessonContent: string;
    sections: DraftSectionInput[];
    skipped: DraftSkippedItem[];
    traceId: string | null;
    totalBlocks: number;
    editedBlocks: number;
    removedBlocks: number;
    restoredSkipped: number;
    originalBlockTextByKey: Record<string, string>;
    statementTextById: Record<string, string>;
    rawStatements: Array<{ id: string; text: string }>;
  }>({
    mode: "raw",
    lessonContent: "",
    sections: [],
    skipped: [],
    traceId: null,
    totalBlocks: 0,
    editedBlocks: 0,
    removedBlocks: 0,
    restoredSkipped: 0,
    originalBlockTextByKey: {},
    statementTextById: {},
    rawStatements: [],
  });

  // Target Lesson & synthesis state (Step 2 + Archive-only)
  const [topics, setTopics] = useState<RoadmapMeta[]>([]);
  const [isLoadingTopics, setIsLoadingTopics] = useState(false);
  const [isLoadingOutline, setIsLoadingOutline] = useState(false);
  const [sections, setSections] = useState<string[]>([]);
  const [lessons, setLessons] = useState<ChecklistItem[]>([]);
  const [mode, setMode] = useState<TargetMode>("create_lesson");
  const [topicMode, setTopicMode] = useState<"existing" | "new_topic">("existing");
  const [topicSlug, setTopicSlug] = useState("");
  const [newTopicTitle, setNewTopicTitle] = useState("");
  const [section, setSection] = useState("");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<LessonStatus>("target");
  const [lessonId, setLessonId] = useState("");
  const [relatedLessonIds, setRelatedLessonIds] = useState<string[]>([]);
  const [draftsByItemId, setDraftsByItemId] = useState<Record<string, StatementDraft[]>>({});
  const [autoFilteredCount, setAutoFilteredCount] = useState(0);
  const [compactByItemId, setCompactByItemId] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showFieldErrors, setShowFieldErrors] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setStep("shortlist");
      setSelectedIds(initialItemIds ?? []);
      setConfirmDeleteId(null);
      setShowFieldErrors(false);
      setErrorMessage(null);
    }
  }

  const orderedSavedItems = useMemo(
    () => sortSavedItemsByAbotPriority(savedItems, matchByItemId),
    [matchByItemId, savedItems]
  );

  const savedIdSet = useMemo(() => new Set(savedItems.map((it) => it.id)), [savedItems]);
  const validSelectedIds = useMemo(
    () => selectedIds.filter((id) => savedIdSet.has(id)),
    [savedIdSet, selectedIds]
  );
  const selectedItems = useMemo(() => {
    const picked = new Set(validSelectedIds);
    return orderedSavedItems.filter((it) => picked.has(it.id));
  }, [orderedSavedItems, validSelectedIds]);

  const clusterPills = useMemo(
    () => buildClusterPills(orderedSavedItems, matchByItemId),
    [matchByItemId, orderedSavedItems]
  );
  const relatedCandidates = useMemo(
    () => buildUniqueRelatedCandidates(selectedItems, matchByItemId),
    [matchByItemId, selectedItems]
  );

  const hasNonReadySelected = selectedItems.some((it) => it.ingestStatus !== "ready");
  const hasTooManyForLesson = selectedItems.length > MAX_BATCH_SOURCES;
  const allSelected = savedItems.length > 0 && validSelectedIds.length === savedItems.length;
  const totalSelectedStatements = selectedItems.reduce((sum, it) => {
    const list = draftsByItemId[it.id] ?? [];
    return sum + list.filter((d) => d.isSelected && d.text.trim()).length;
  }, 0);

  const scrollToTop = () => {
    if (bodyScrollRef.current) bodyScrollRef.current.scrollTop = 0;
  };

  const handleClose = () => {
    if (isSubmitting || Boolean(deletingRowId)) return;
    onClose();
  };

  const loadOutlineForTopic = (slug: string) => {
    setSections([]);
    setLessons([]);
    if (!slug) return;
    setIsLoadingOutline(true);
    roadmapService
      .fetchRoadmapBySlug(slug, { mode: "outline" })
      .then((data) => {
        setSections(data.sections.filter((s): s is string => s !== null));
        setLessons(data.items);
      })
      .catch(() => setErrorMessage("Không tải được bài của Topic này."))
      .finally(() => setIsLoadingOutline(false));
  };

  const handleTopicChange = (slug: string) => {
    setErrorMessage(null);
    setTopicSlug(slug);
    setSection("");
    setLessonId("");
    loadOutlineForTopic(slug);
  };

  const toggleItemSelection = (id: string) => {
    setErrorMessage(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleAll = () => {
    setErrorMessage(null);
    setSelectedIds(allSelected ? [] : savedItems.map((it) => it.id));
  };

  const handleDeleteRow = async (item: NewsItemDto) => {
    setDeletingRowId(item.id);
    setErrorMessage(null);
    try {
      await onDeleteItem(item);
      setSelectedIds((prev) => prev.filter((id) => id !== item.id));
      setConfirmDeleteId(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Không thể xoá bài tin.");
    } finally {
      setDeletingRowId(null);
    }
  };

  const handleAbotSuggest = async () => {
    if (savedItems.length === 0 || isMatching) return;
    setIsMatching(true);
    setErrorMessage(null);
    try {
      const pendingIds = savedItems.filter((it) => !matchByItemId[it.id]).map((it) => it.id);
      const targetIds = pendingIds.length > 0 ? pendingIds : savedItems.map((it) => it.id);
      const res = await newsService.matchNewsBatchLessons(targetIds);
      const mergedMatches = { ...matchByItemId, ...res.results };
      setMatchByItemId(mergedMatches);
      if (validSelectedIds.length === 0) {
        const autoIds = pickAutoCheckedAbotIds(savedItems, mergedMatches);
        if (autoIds.length > 0) {
          setSelectedIds(autoIds);
        }
      }
      if (res.failedIds.length > 0) {
        const matchedCount = Object.keys(res.results).length;
        setErrorMessage(
          matchedCount > 0
            ? `Đã gợi ý ${matchedCount} bài; ${res.failedIds.length} bài chưa đối chiếu được từ Abot.`
            : "Abot chưa đối chiếu được bài nào. Thử lại sau vài giây."
        );
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Không thể lấy gợi ý nhóm từ Abot."
      );
    } finally {
      setIsMatching(false);
    }
  };

  const prepareCompactDrafts = (targetItems: NewsItemDto[]) => {
    setCompactByItemId((prev) => {
      const next = { ...prev };
      for (const item of targetItems) {
        if (!next[item.id]) {
          next[item.id] = resolveDefaultCompactSummary(item);
        }
      }
      return next;
    });
  };

  const handleOpenArchiveStep = () => {
    if (selectedItems.length === 0) return;
    setErrorMessage(null);
    setShowFieldErrors(false);
    prepareCompactDrafts(selectedItems);
    setStep("archive");
    scrollToTop();
  };

  const canOpenSynthesize =
    selectedItems.length > 0 && !hasNonReadySelected && !hasTooManyForLesson;

  const prepareSynthesizeStep = () => {
    setErrorMessage(null);
    setShowFieldErrors(false);
    prepareCompactDrafts(selectedItems);

    const prepared = prepareBatchStatementDrafts(selectedItems, draftsByItemId);
    setDraftsByItemId((prev) => ({ ...prev, ...prepared.draftsByItemId }));
    setAutoFilteredCount(prepared.autoFilteredCount);

    const target = pickMajorityTarget(selectedItems, matchByItemId);
    const sourceDefaultTopicSlug =
      target.mode === "create_lesson" && !target.topicSlug
        ? resolveDefaultTopicFromSources(selectedItems, sources)
        : "";
    const resolvedTopicSlug = target.topicSlug || sourceDefaultTopicSlug;
    setMode(target.mode);
    setTopicMode(resolvedTopicSlug ? "existing" : target.topicMode);
    setTopicSlug(resolvedTopicSlug);
    setNewTopicTitle(target.newTopicTitle);
    setSection(target.section);
    setLessonId(target.lessonId);
    setTitle(deriveLessonTitle(selectedItems, matchByItemId));
    setStatus("target");
    setRelatedLessonIds([]);
    setStep("synthesize");
    scrollToTop();

    if (topics.length === 0) {
      setIsLoadingTopics(true);
      roadmapService
        .fetchAllRoadmaps()
        .then((data) => {
          setTopics(data.roadmaps);
          if (resolvedTopicSlug && !data.roadmaps.some((r) => r.slug === resolvedTopicSlug)) {
            setTopicSlug("");
          }
        })
        .catch(() => setErrorMessage("Không tải được danh sách Topic."))
        .finally(() => setIsLoadingTopics(false));
    }
    if (resolvedTopicSlug) {
      loadOutlineForTopic(resolvedTopicSlug);
    }
  };

  const handleOpenSynthesizeStep = () => {
    if (!canOpenSynthesize) return;
    prepareSynthesizeStep();
  };

  // The reader shortcut opens the sheet on step 2: same path as the button, run once per opening after
  // the render that applied initialItemIds. Not data fetching for render (it may load the Topic list,
  // exactly as clicking "Tổng hợp → Lesson" does). Layout effect so step 1 is never painted first.
  const openInitialStep = useEffectEvent(() => {
    if (initialStep === "synthesize" && canOpenSynthesize) {
      prepareSynthesizeStep();
    }
  });

  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot "open on step 2" request from the parent's long-press event, same handler as the button; needs the selection applied by the previous render
    if (open) openInitialStep();
  }, [open]);

  const updateItemDraft = (
    itemId: string,
    index: number,
    patch: Partial<StatementDraft>
  ) => {
    setDraftsByItemId((prev) => ({
      ...prev,
      [itemId]: (prev[itemId] ?? []).map((d, idx) => (idx === index ? { ...d, ...patch } : d)),
    }));
  };

  const finishBatchSuccess = (processedIds: string[], message: string) => {
    const processedSet = new Set(processedIds);
    const remainingCount = savedItems.filter((it) => !processedSet.has(it.id)).length;
    setSelectedIds((prev) => prev.filter((id) => !processedSet.has(id)));
    if (remainingCount === 0) {
      onClose();
      onCompleted({ archivedIds: processedIds, viewAfter: "savedArchived", message });
    } else {
      setStep("shortlist");
      scrollToTop();
      onCompleted({ archivedIds: processedIds, message });
    }
  };

  const handleConfirmArchiveOnly = async () => {
    if (selectedItems.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const payload = selectedItems.map((it) => ({
        newsItemId: it.id,
        compactSummary: (compactByItemId[it.id] ?? resolveDefaultCompactSummary(it)).trim(),
      }));
      await newsService.archiveNewsItems(payload);
      finishBatchSuccess(
        selectedItems.map((it) => it.id),
        `Đã nén ${selectedItems.length} bài vào Lưu trữ`
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Không thể lưu trữ các bài đã chọn."
      );
      scrollToTop();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSynthesizeResult = (
    result: Awaited<ReturnType<typeof newsService.processNewsBatch>>,
    sourcesPayload: ReturnType<typeof buildSynthesizeSources>
  ) => {
    if (result.kind === "created") {
      markRoadmapRefreshPending();
      const relocatedNotice =
        result.relocatedSections && result.relocatedSections.length > 0
          ? ` Mục ${result.relocatedSections.join(", ")} đã đổi tên, đoạn mới được đặt ở cuối bài.`
          : "";
      finishBatchSuccess(
        sourcesPayload.map((s) => s.newsItemId),
        `Đã tổng hợp ${sourcesPayload.length} bài vào Lesson & chuyển sang Lưu trữ.${relocatedNotice}`
      );
      return;
    }
    if (result.kind === "duplicate") {
      setErrorMessage(
        `Topic này đã có bài "${result.existing.title}". Đổi tiêu đề hoặc chọn "Nối Lesson cũ".`
      );
    } else if (result.kind === "already_integrated") {
      setErrorMessage("Một trong các bài đã được đưa vào Lesson này trước đó.");
    } else {
      setErrorMessage(result.message);
    }
    scrollToTop();
  };

  const handleOpenDraftStep = async () => {
    const sourcesPayload = buildSynthesizeSources(
      selectedItems,
      draftsByItemId,
      compactByItemId,
      true
    );
    const validationError = validateSynthesisForm({
      mode,
      topicMode,
      topicSlug,
      newTopicTitle,
      title,
      lessonId,
      selectedCount: selectedItems.length,
      sources: sourcesPayload,
    });
    if (validationError) {
      setShowFieldErrors(true);
      setErrorMessage(validationError);
      return;
    }

    setShowFieldErrors(false);
    setErrorMessage(null);

    const flatStatements: Array<{ id: string; newsItemId: string; text: string }> = [];
    const statementTextById: Record<string, string> = {};
    for (const src of sourcesPayload) {
      for (const st of src.statements) {
        const id = st.statementId!;
        flatStatements.push({ id, newsItemId: src.newsItemId, text: st.text });
        statementTextById[id] = st.text;
      }
    }

    setStep("draft");
    setIsLoading(true);
    scrollToTop();

    const targetTitle =
      mode === "append_to_lesson"
        ? lessons.find((l) => l.id === lessonId)?.title || title.trim() || "Lesson"
        : title.trim();

    const response = await newsService.draftNewsLesson({
      mode,
      ...(mode === "append_to_lesson" ? { lessonId } : {}),
      ...(mode === "create_lesson" && topicMode === "new_topic"
        ? { newTopicTitle: newTopicTitle.trim() }
        : { roadmapSlug: topicSlug }),
      section: section.trim() || null,
      title: targetTitle,
      statements: flatStatements,
    });

    setIsLoading(false);

    if (response.mode === "draft") {
      const originalBlockTextByKey: Record<string, string> = {};
      let totalBlocks = 0;
      for (const sec of response.draft.sections) {
        for (const blk of sec.blocks) {
          totalBlocks += 1;
          originalBlockTextByKey[blk.statementIds.join(",")] = blk.text.trim();
        }
      }
      setDraftState({
        mode: "draft",
        lessonContent: response.lessonContent,
        sections: response.draft.sections,
        skipped: response.draft.skipped,
        traceId: response.draft.traceId,
        totalBlocks,
        editedBlocks: 0,
        removedBlocks: 0,
        restoredSkipped: 0,
        originalBlockTextByKey,
        statementTextById,
        rawStatements: flatStatements.map(({ id, text }) => ({ id, text })),
      });
    } else {
      setDraftState((prev) => ({
        mode: "raw",
        rawReason: response.reason,
        lessonContent: response.lessonContent || prev.lessonContent,
        sections: [],
        skipped: [],
        traceId: null,
        totalBlocks: 0,
        editedBlocks: 0,
        removedBlocks: 0,
        restoredSkipped: 0,
        originalBlockTextByKey: {},
        statementTextById,
        rawStatements: flatStatements.map(({ id, text }) => ({ id, text })),
      }));
    }
  };

  const handleSwitchToRaw = () => {
    setIsLoading(false);
    setDraftState((prev) => ({
      ...prev,
      mode: "raw",
      rawReason: "unavailable",
    }));
  };

  const handleConfirmSynthesize = async () => {
    if (isSubmitting) return;
    const isDraftMode = draftState.mode === "draft" && draftState.sections.length > 0;
    const sourcesPayload = buildSynthesizeSources(
      selectedItems,
      draftsByItemId,
      compactByItemId,
      isDraftMode
    );
    const validationError = validateSynthesisForm({
      mode,
      topicMode,
      topicSlug,
      newTopicTitle,
      title,
      lessonId,
      selectedCount: selectedItems.length,
      sources: sourcesPayload,
    });
    if (validationError) {
      setShowFieldErrors(true);
      setErrorMessage(validationError);
      return;
    }

    setShowFieldErrors(false);
    const request = buildSynthesizeRequest({
      mode,
      topicMode,
      topicSlug,
      newTopicTitle,
      section,
      title,
      status,
      lessonId,
      relatedLessonIds,
      sources: sourcesPayload,
      ...(isDraftMode
        ? {
            draft: { sections: draftState.sections },
            draftMeta: {
              traceId: draftState.traceId,
              totalBlocks: draftState.totalBlocks,
              editedBlocks: draftState.editedBlocks,
              removedBlocks: draftState.removedBlocks,
              restoredSkipped: draftState.restoredSkipped,
            },
          }
        : {}),
    });

    setIsSubmitting(true);
    setErrorMessage(null);
    const result = await newsService.processNewsBatch(request);
    setIsSubmitting(false);
    handleSynthesizeResult(result, sourcesPayload);
  };

  const stepMeta = STEP_META[step];

  const handleUpdateCompact = (itemId: string, value: string) =>
    setCompactByItemId((prev) => ({ ...prev, [itemId]: value }));

  const handleToggleRelated = (id: string) =>
    setRelatedLessonIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      side="right"
      swipeToClose={!isSubmitting && !deletingRowId}
      label="Process tuần"
      className="roadmap-theme touch-pan-y sm:max-w-xl"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-4 py-3 pt-[max(0.875rem,env(safe-area-inset-top))] sm:px-5 sm:py-4 sm:pt-4">
          <div className="flex min-w-0 items-center gap-2">
            {step !== "shortlist" && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={isSubmitting}
                onClick={() => {
                  setErrorMessage(null);
                  setShowFieldErrors(false);
                  setStep(step === "draft" ? "synthesize" : "shortlist");
                }}
                aria-label={step === "draft" ? "Quay lại Bước 2" : "Quay lại Bước 1"}
                className="shrink-0 rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className={cn(ROADMAP_MODAL_TITLE_CLASS, "truncate")}>{stepMeta.title}</h2>
                <span className="shrink-0 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                  {stepMeta.badge}
                </span>
              </div>
              {step === "synthesize" && (
                <p className="text-xs tabular-nums text-muted-foreground">
                  {selectedItems.length} bài nguồn · {totalSelectedStatements} ý
                </p>
              )}
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={isSubmitting || Boolean(deletingRowId)}
            onClick={handleClose}
            aria-label="Đóng"
            className="shrink-0 rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </header>

        {step === "shortlist" && (
          <ShortlistToolbar
            savedCount={savedItems.length}
            allSelected={allSelected}
            isMatching={isMatching}
            clusterPills={clusterPills}
            onSuggest={() => void handleAbotSuggest()}
            onToggleAll={handleToggleAll}
            onSelectCluster={setSelectedIds}
          />
        )}

        <ProcessErrorBanner message={errorMessage} onDismiss={() => setErrorMessage(null)} />

        <div
          ref={bodyScrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
        >
          {step === "shortlist" && (
            <ShortlistStep
              savedItems={orderedSavedItems}
              validSelectedIds={validSelectedIds}
              matchByItemId={matchByItemId}
              confirmDeleteId={confirmDeleteId}
              deletingRowId={deletingRowId}
              onToggleItem={toggleItemSelection}
              onConfirmDelete={setConfirmDeleteId}
              onDeleteRow={(item) => void handleDeleteRow(item)}
            />
          )}

          {step === "archive" && (
            <ArchiveStep
              selectedItems={selectedItems}
              compactByItemId={compactByItemId}
              onUpdateCompact={handleUpdateCompact}
            />
          )}

          {step === "synthesize" && (
            <SynthesizeStep
              topicFieldId={topicFieldId}
              titleFieldId={titleFieldId}
              lessonFieldId={lessonFieldId}
              mode={mode}
              topicMode={topicMode}
              topicSlug={topicSlug}
              newTopicTitle={newTopicTitle}
              topics={topics}
              section={section}
              sections={sections}
              title={title}
              status={status}
              lessonId={lessonId}
              lessons={lessons}
              isLoadingTopics={isLoadingTopics}
              isLoadingOutline={isLoadingOutline}
              selectedItems={selectedItems}
              draftsByItemId={draftsByItemId}
              autoFilteredCount={autoFilteredCount}
              totalSelectedStatements={totalSelectedStatements}
              relatedCandidates={relatedCandidates}
              relatedLessonIds={relatedLessonIds}
              compactByItemId={compactByItemId}
              showFieldErrors={showFieldErrors}
              onModeChange={(nextMode) => {
                setErrorMessage(null);
                setShowFieldErrors(false);
                if (nextMode === "append_to_lesson") {
                  setTopicMode("existing");
                }
                setMode(nextMode);
              }}
              onTopicModeChange={(nextTopicMode) => {
                setErrorMessage(null);
                setShowFieldErrors(false);
                setTopicMode(nextTopicMode);
              }}
              onTopicChange={handleTopicChange}
              onNewTopicTitleChange={(nextTitle) => {
                setErrorMessage(null);
                setNewTopicTitle(nextTitle);
              }}
              onSectionChange={setSection}
              onTitleChange={(nextTitle) => {
                setErrorMessage(null);
                setTitle(nextTitle);
              }}
              onStatusChange={setStatus}
              onLessonChange={(nextLesson) => {
                setErrorMessage(null);
                setLessonId(nextLesson);
              }}
              onUpdateDraft={updateItemDraft}
              onToggleRelated={handleToggleRelated}
              onQuickSelectLesson={(cand) => {
                setErrorMessage(null);
                setShowFieldErrors(false);
                setMode("append_to_lesson");
                setTopicMode("existing");
                if (cand.topicSlug && cand.topicSlug !== topicSlug) {
                  setTopicSlug(cand.topicSlug);
                  loadOutlineForTopic(cand.topicSlug);
                }
                setLessonId(cand.lessonId);
              }}
              onUpdateCompact={handleUpdateCompact}
            />
          )}

          {step === "draft" && (
            <LessonDraftPreview
              mode={draftState.mode}
              isLoading={isLoading}
              rawReason={draftState.rawReason}
              lessonMode={mode}
              lessonContent={draftState.lessonContent}
              sections={draftState.sections}
              skipped={draftState.skipped}
              statementTextById={draftState.statementTextById}
              rawStatements={draftState.rawStatements}
              originalBlockTextByKey={draftState.originalBlockTextByKey}
              editedBlocks={draftState.editedBlocks}
              removedBlocks={draftState.removedBlocks}
              restoredSkipped={draftState.restoredSkipped}
              onChange={(next: DraftChangePayload) =>
                setDraftState((prev) => ({
                  ...prev,
                  sections: next.sections,
                  skipped: next.skipped,
                  editedBlocks: next.editedBlocks,
                  removedBlocks: next.removedBlocks,
                  restoredSkipped: next.restoredSkipped,
                }))
              }
              onSwitchToRaw={handleSwitchToRaw}
              onArchiveInstead={() => {
                setErrorMessage(null);
                setStep("archive");
              }}
            />
          )}
        </div>

        <ProcessSheetFooter
          step={step}
          selectedCount={validSelectedIds.length}
          hasNonReadySelected={hasNonReadySelected}
          hasTooManyForLesson={hasTooManyForLesson}
          isBusyRow={Boolean(deletingRowId)}
          isSubmitting={isSubmitting}
          isLoading={isLoading}
          isDraftEmpty={
            draftState.mode === "draft" &&
            draftState.sections.reduce((sum, sec) => sum + sec.blocks.length, 0) === 0
          }
          onOpenArchive={handleOpenArchiveStep}
          onOpenSynthesize={handleOpenSynthesizeStep}
          onOpenDraft={() => void handleOpenDraftStep()}
          onBackToShortlist={() => {
            setErrorMessage(null);
            setShowFieldErrors(false);
            setStep("shortlist");
          }}
          onBackToSynthesize={() => {
            setErrorMessage(null);
            setStep("synthesize");
          }}
          onConfirmArchive={() => void handleConfirmArchiveOnly()}
          onConfirmSynthesize={() => void handleConfirmSynthesize()}
        />
      </div>
    </Sheet>
  );
}
