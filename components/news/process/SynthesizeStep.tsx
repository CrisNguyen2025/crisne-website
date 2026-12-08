"use client";

import React, { useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Loader2, StickyNote } from "lucide-react";
import type { NewsItemDto } from "@/lib/news/schemas";
import type {
  KnowledgeRelationType,
  MatchLessonCandidateDto,
} from "@/lib/provenance/relations";
import {
  MAX_COMPACT_SUMMARY_LENGTH,
  MAX_STATEMENTS_PER_BATCH,
  type RelatedLessonLinkInput,
} from "@/lib/provenance/schemas";
import type { StatementDraft } from "@/lib/provenance/statement-dedupe";
import { LESSON_STATUSES, type LessonStatus } from "@/lib/roadmap/status";
import type { ChecklistItem, RoadmapMeta } from "@/lib/roadmap/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { STATUS_ICON } from "@/components/roadmap/LessonStatus";
import {
  ROADMAP_INPUT_CLASS,
  RoadmapFieldLabel,
} from "@/components/roadmap/RoadmapFormPrimitives";
import { SectionField } from "@/components/roadmap/SectionField";
import {
  LESSON_STATUS_ACTIVE_PILL_CLASS,
  LESSON_STATUS_DISPLAY,
  StatementDraftCard,
} from "../LessonIntegrationFields";
import { resolveDefaultCompactSummary, type TargetMode } from "./types";

export interface SynthesizeStepProps {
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
  zeroStatementCount?: number;
  archiveZeroItems?: boolean;
  onArchiveZeroItemsChange?: (checked: boolean) => void;
  relatedCandidates: MatchLessonCandidateDto[];
  relatedLessons: RelatedLessonLinkInput[];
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
  onKeepMainStatementsOnly: () => void;
  onClearAllStatements: () => void;
  onToggleRelated: (candidate: MatchLessonCandidateDto) => void;
  onChangeRelatedType: (lessonId: string, type: KnowledgeRelationType) => void;
  onQuickSelectLesson: (candidate: MatchLessonCandidateDto) => void;
  onUpdateCompact: (itemId: string, val: string) => void;
  onCopyCommand: () => void;
  copiedCommand: boolean;
}

function CgentCommandBanner({
  onCopyCommand,
  copiedCommand,
}: {
  onCopyCommand: () => void;
  copiedCommand: boolean;
}) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/40 px-3.5 py-2.5">
      <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
        Cần biên tập sâu hoặc <code className="font-mono text-foreground">replace_h2</code>? Chép lệnh để{" "}
        <strong className="text-foreground">Coding Agent</strong> xử lý qua{" "}
        <code className="font-mono text-foreground">cgent</code> MCP (0 token server).
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onCopyCommand}
        className="h-8 shrink-0 gap-1.5 rounded-full border-[var(--editorial-accent)]/40 bg-card px-3 text-xs font-semibold text-[var(--editorial-accent)] hover:bg-[var(--editorial-accent-soft)] cursor-pointer"
      >
        {copiedCommand ? (
          <Check className="size-3.5" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
        <span>{copiedCommand ? "Đã chép lệnh" : "Chép lệnh cgent"}</span>
      </Button>
    </section>
  );
}

export function SynthesizeStep({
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
  zeroStatementCount = 0,
  archiveZeroItems = true,
  onArchiveZeroItemsChange,
  relatedCandidates,
  relatedLessons,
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
  onKeepMainStatementsOnly,
  onClearAllStatements,
  onToggleRelated,
  onChangeRelatedType,
  onQuickSelectLesson,
  onUpdateCompact,
  onCopyCommand,
  copiedCommand,
}: SynthesizeStepProps) {
  const [showCompactEditor, setShowCompactEditor] = useState(false);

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

  const relationTypeById = new Map(relatedLessons.map((link) => [link.lessonId, link.type]));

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

      <CgentCommandBanner onCopyCommand={onCopyCommand} copiedCommand={copiedCommand} />

      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Ý sẽ đưa vào (giữ Provenance)
          </h3>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onKeepMainStatementsOnly}
              className="h-7 rounded-full px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Chỉ giữ ý chính
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onClearAllStatements}
              className="h-7 rounded-full px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Bỏ chọn hết
            </Button>
            <span
              className={cn(
                "text-xs font-medium tabular-nums",
                isStatementsInvalid ? "font-semibold text-destructive" : "text-muted-foreground"
              )}
            >
              {totalSelectedStatements}/{MAX_STATEMENTS_PER_BATCH}
            </span>
          </div>
        </div>

        {autoFilteredCount > 0 && (
          <p className="rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
            Đã tự bỏ chọn {autoFilteredCount} ý trùng / ít giá trị giữa các bài nguồn.
          </p>
        )}

        {zeroStatementCount > 0 && totalSelectedStatements > 0 && onArchiveZeroItemsChange && (
          <label className="flex items-start gap-2.5 rounded-xl border border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] px-3 py-2 text-xs text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={archiveZeroItems}
              onChange={(e) => onArchiveZeroItemsChange(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 rounded border-input accent-[var(--editorial-accent)] cursor-pointer"
            />
            <span>
              Có {zeroStatementCount} bài không còn ý nào được chọn (do trùng lặp/bỏ chọn) — tự nén luôn sang Lưu trữ khi chốt Lesson
            </span>
          </label>
        )}

        {selectedItems.map((item) => {
          const itemDrafts = draftsByItemId[item.id] ?? [];
          const hasSelectedStatement = itemDrafts.some((d) => d.isSelected && d.text.trim());
          const personalNote = item.personalNote?.trim();
          return (
            <div
              key={item.id}
              className="space-y-2 rounded-2xl border border-border bg-card p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 flex-1 line-clamp-1 text-xs font-semibold text-[var(--editorial-accent)]">
                  Nguồn: {item.domain} · {item.title}
                </p>
                {!hasSelectedStatement && (
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    0 ý được chọn
                  </span>
                )}
              </div>
              {personalNote && (
                <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground">
                  <StickyNote className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="font-medium text-foreground">Ghi chú riêng (chỉ để đối chiếu, không đưa vào Lesson): </span>
                    {personalNote}
                  </p>
                </div>
              )}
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
            Gắn liên kết giữa Lesson (KnowledgeRelation)
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {relatedCandidates.map((cand) => {
              const linkType = relationTypeById.get(cand.lessonId);
              const active = Boolean(linkType);
              const activeChipClass =
                linkType === "contradicts"
                  ? "border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] font-semibold text-[var(--status-learning)]"
                  : "border-[var(--editorial-accent)]/40 bg-[var(--editorial-accent-soft)] font-semibold text-[var(--editorial-accent)]";
              return (
                <div key={cand.lessonId} className="inline-flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => onToggleRelated(cand)}
                    className={cn(
                      "h-8 gap-1 rounded-full px-3 text-xs cursor-pointer",
                      active
                        ? activeChipClass
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {active && <Check className="size-3" aria-hidden="true" />}
                    <span>{cand.title}</span>
                    {!active && cand.contradictionWarning && (
                      <span className="ml-1 rounded bg-[var(--status-learning-bg)] px-1 text-xs text-[var(--status-learning)]">
                        Trái chiều?
                      </span>
                    )}
                  </Button>
                  {active && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label={`Đổi loại liên kết cho ${cand.title}`}
                      onClick={() =>
                        onChangeRelatedType(
                          cand.lessonId,
                          linkType === "contradicts" ? "relates" : "contradicts"
                        )
                      }
                      className="h-7 rounded-full border border-border px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {linkType === "contradicts" ? "Trái chiều" : "Liên quan"}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-2 pb-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={showCompactEditor}
          onClick={() => setShowCompactEditor((prev) => !prev)}
          className="h-8 w-full justify-between rounded-xl border border-border bg-muted/30 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <span>Bản nén sang Lưu trữ ({selectedItems.length} bài)</span>
          {showCompactEditor ? (
            <ChevronDown className="size-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-4" aria-hidden="true" />
          )}
        </Button>

        {showCompactEditor && (
          <div className="space-y-2">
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
          </div>
        )}
      </section>
    </div>
  );
}
