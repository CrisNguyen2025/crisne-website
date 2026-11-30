"use client";

import React, { useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookPlus,
  CheckCircle2,
  ChevronDown,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { NewsItemDto } from "@/lib/news/schemas";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";
import type { IntegrateRequest } from "@/lib/provenance/schemas";
import { lessonPath } from "@/lib/roadmap/paths";
import { markRoadmapRefreshPending } from "@/lib/roadmap/pending-write";
import { LESSON_STATUSES, type LessonStatus } from "@/lib/roadmap/status";
import type { ChecklistItem, RoadmapMeta } from "@/lib/roadmap/types";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { LessonStatusBadge, STATUS_ICON } from "@/components/roadmap/LessonStatus";
import {
  ROADMAP_INPUT_CLASS,
  ROADMAP_MODAL_TITLE_CLASS,
  RoadmapFieldLabel,
  RoadmapFormError,
} from "@/components/roadmap/RoadmapFormPrimitives";
import { SectionField } from "@/components/roadmap/SectionField";
import * as newsService from "@/logic/news/newsService";
import * as roadmapService from "@/logic/roadmap/roadmapService";
import {
  LESSON_STATUS_ACTIVE_PILL_CLASS,
  LESSON_STATUS_DISPLAY,
  MAX_STATEMENTS_PER_SOURCE,
  type StatementDraft,
  StatementDraftCard,
  toStatementDrafts,
} from "./LessonIntegrationFields";

const MAX_STATEMENTS = MAX_STATEMENTS_PER_SOURCE;
const STATUS_LABEL = LESSON_STATUS_DISPLAY;
const STATUS_ACTIVE_PILL_CLASS = LESSON_STATUS_ACTIVE_PILL_CLASS;

type Mode = IntegrateRequest["mode"];
type Step = "pick" | "preview" | "done";

const STEP_BADGE_LABEL: Record<Step, string> = {
  pick: "Bước 1/2",
  preview: "Bước 2/2",
  done: "Hoàn tất",
};

function AdvisorMatchesPanel({
  advisorResult,
  relatedLessonIds,
  onToggleRelated,
  onChooseAppend,
}: {
  advisorResult: MatchLessonsResponseDto;
  relatedLessonIds: string[];
  onToggleRelated: (id: string) => void;
  onChooseAppend: (topicSlug: string, lessonId: string) => void;
}) {
  return (
    <div className="space-y-2.5 rounded-xl border border-[var(--editorial-accent)]/30 bg-card p-3.5 text-xs">
      {advisorResult.suggestedTopicSlug && (
        <div className="flex items-start gap-2 text-foreground">
          <Sparkles className="mt-0.5 size-3.5 shrink-0 text-[var(--editorial-accent)]" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5 leading-relaxed">
            <p>
              <span className="text-muted-foreground">Đề xuất đích: </span>
              <span className="font-medium text-foreground">
                {advisorResult.suggestedTopicTitle || advisorResult.suggestedTopicSlug}
                {advisorResult.suggestedSection ? ` › ${advisorResult.suggestedSection}` : ""}
              </span>
            </p>
            {advisorResult.matchReason && (
              <p className="text-muted-foreground">{advisorResult.matchReason}</p>
            )}
          </div>
        </div>
      )}

      {advisorResult.matches.length === 0 ? (
        <p className="text-muted-foreground">Chưa thấy bài gần nghĩa trong kho.</p>
      ) : (
        <div className="space-y-2">
          <p className="font-medium text-muted-foreground">
            Bài liên quan (chọn để gắn quan hệ relates hoặc nối vào):
          </p>
          <ul className="space-y-2">
            {advisorResult.matches.map((match) => (
              <li
                key={match.lessonId}
                className="space-y-1.5 rounded-lg border border-border/80 bg-background p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <label className="flex min-w-0 flex-1 items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={relatedLessonIds.includes(match.lessonId)}
                      onChange={() => onToggleRelated(match.lessonId)}
                      className="mt-0.5 size-3.5 shrink-0 rounded border-input accent-[var(--editorial-accent)] cursor-pointer"
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere] text-xs font-medium leading-snug text-foreground">
                      {match.title}
                    </span>
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => onChooseAppend(match.topicSlug, match.lessonId)}
                    className="h-6 shrink-0 px-2 text-xs font-medium text-[var(--editorial-accent)] hover:bg-[var(--editorial-accent-soft)] cursor-pointer"
                  >
                    Chọn nối vào
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pl-5 text-xs text-muted-foreground">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {match.topicTitle}
                    {match.section ? ` › ${match.section}` : ""}
                  </span>
                  {match.duplicateWarning && (
                    <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 font-medium text-destructive">
                      Có thể trùng
                    </span>
                  )}
                  {match.versionUpdateHint && (
                    <span className="rounded-md bg-[var(--status-learning-bg)] px-1.5 py-0.5 font-medium text-[var(--status-learning)]">
                      Cần cập nhật version
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface AddToLessonSheetProps {
  item: NewsItemDto;
  isDisabled?: boolean;
}

/**
 * "Đưa vào Lesson" (ADR-0017): the Owner picks which takeaways to keep, edits them, picks a new or existing
 * Lesson, checks a preview, then saves. Each saved sentence keeps where it came from. Data loads on the
 * Owner's actions (open, pick a Topic), not in an effect.
 */
export function AddToLessonSheet({ item, isDisabled = false }: AddToLessonSheetProps) {
  const topicFieldId = useId();
  const titleFieldId = useId();
  const lessonFieldId = useId();
  const bodyScrollRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<Step>("pick");
  const [drafts, setDrafts] = useState<StatementDraft[]>([]);
  const [mode, setMode] = useState<Mode>("create_lesson");
  const [topics, setTopics] = useState<RoadmapMeta[]>([]);
  const [topicSlug, setTopicSlug] = useState("");
  const [sections, setSections] = useState<string[]>([]);
  const [lessons, setLessons] = useState<ChecklistItem[]>([]);
  const [section, setSection] = useState("");
  const [title, setTitle] = useState(item.title);
  const [status, setStatus] = useState<LessonStatus>("target");
  const [lessonId, setLessonId] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isMatching, setIsMatching] = useState(false);
  const [advisorResult, setAdvisorResult] = useState<MatchLessonsResponseDto | null>(null);
  const [relatedLessonIds, setRelatedLessonIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);

  const selected = drafts.filter((d) => d.isSelected && d.text.trim());
  const allSelected = drafts.length > 0 && drafts.every((d) => d.isSelected);
  const hasTarget = mode === "create_lesson" ? Boolean(topicSlug && title.trim()) : Boolean(topicSlug && lessonId);
  const canContinue = selected.length > 0 && selected.length <= MAX_STATEMENTS && hasTarget;
  const topicTitle = topics.find((t) => t.slug === topicSlug)?.title ?? topicSlug;
  const lessonTitle = lessons.find((l) => l.id === lessonId)?.title ?? "";

  const goToStep = (nextStep: Step) => {
    setStep(nextStep);
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  };

  const handleOpen = () => {
    setIsOpen(true);
    goToStep("pick");
    setDrafts(toStatementDrafts(item.takeaways));
    setTitle(item.title);
    setErrorMessage(null);
    setSavedPath(null);
    setAdvisorResult(null);
    setRelatedLessonIds([]);
    setIsLoading(true);
    roadmapService
      .fetchAllRoadmaps()
      .then((data) => setTopics(data.roadmaps))
      .catch(() => setErrorMessage("Không tải được danh sách Topic."))
      .finally(() => setIsLoading(false));
  };

  const handleClose = () => {
    if (isSubmitting) return;
    setIsOpen(false);
  };

  const handleTopicChange = (slug: string) => {
    setErrorMessage(null);
    setTopicSlug(slug);
    setSection("");
    setLessonId("");
    setSections([]);
    setLessons([]);
    if (!slug) return;
    setIsLoading(true);
    roadmapService
      .fetchRoadmapBySlug(slug, { mode: "outline" })
      .then((data) => {
        setSections(data.sections.filter((s): s is string => s !== null));
        setLessons(data.items);
      })
      .catch(() => setErrorMessage("Không tải được bài của Topic này."))
      .finally(() => setIsLoading(false));
  };

  const updateDraft = (index: number, patch: Partial<StatementDraft>) => {
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  };

  const handleToggleAll = () => {
    const nextSelected = !allSelected;
    setDrafts((prev) => prev.map((d) => ({ ...d, isSelected: nextSelected })));
  };

  const handleMatchLessons = async () => {
    setIsMatching(true);
    setErrorMessage(null);
    try {
      const matched = await newsService.matchNewsItemLessons(item.id);
      setAdvisorResult(matched);
      if (!topicSlug && matched.suggestedTopicSlug) {
        setTopicSlug(matched.suggestedTopicSlug);
        if (matched.suggestedSection) {
          setSection(matched.suggestedSection);
        }
        roadmapService
          .fetchRoadmapBySlug(matched.suggestedTopicSlug, { mode: "outline" })
          .then((data) => {
            setSections(data.sections.filter((s): s is string => s !== null));
            setLessons(data.items);
          })
          .catch(() => {});
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Không thể lấy gợi ý Lesson từ Abot."
      );
    } finally {
      setIsMatching(false);
    }
  };

  const toggleRelatedLesson = (id: string) => {
    setRelatedLessonIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const buildPayload = (): IntegrateRequest => {
    const statements = selected.map((d) => ({
      text: d.text.trim(),
      excerpt: d.original,
      authorType: d.text.trim() === d.original ? ("ai_generated" as const) : ("ai_assisted" as const),
    }));
    const relationPatch =
      relatedLessonIds.length > 0 ? { relatedLessonIds } : {};
    return mode === "create_lesson"
      ? {
          mode,
          roadmapSlug: topicSlug,
          section: section.trim() || null,
          title: title.trim(),
          status,
          statements,
          ...relationPatch,
        }
      : { mode, lessonId, statements, ...relationPatch };
  };

  const handleSave = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    const result = await newsService.addNewsItemToLesson(item.id, buildPayload());
    setIsSubmitting(false);
    switch (result.kind) {
      case "created":
        markRoadmapRefreshPending();
        setSavedPath(lessonPath(result.lesson.roadmapSlug, result.lesson.slug));
        goToStep("done");
        break;
      case "duplicate":
        setErrorMessage(`Topic này đã có bài "${result.existing.title}". Đổi tiêu đề hoặc chọn "Nối vào bài có sẵn".`);
        goToStep("pick");
        break;
      case "already_integrated":
        setErrorMessage("Bài tin này đã được đưa vào bài đó rồi.");
        goToStep("pick");
        break;
      case "error":
        setErrorMessage(result.message);
        if (bodyScrollRef.current) {
          bodyScrollRef.current.scrollTop = 0;
        }
        break;
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={isDisabled}
        onClick={handleOpen}
        className="h-9 gap-1 px-1.5 text-xs font-normal text-muted-foreground hover:bg-accent hover:text-foreground sm:h-8 sm:gap-1.5 sm:px-2 sm:text-sm cursor-pointer"
      >
        <BookPlus className="size-4" aria-hidden="true" />
        Đưa vào Lesson
      </Button>

      <Sheet
        open={isOpen}
        onClose={handleClose}
        side="right"
        swipeToClose={!isSubmitting}
        label="Đưa vào Lesson"
        className="roadmap-theme touch-pan-y sm:max-w-xl"
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-card px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] sm:px-5 sm:py-4 sm:pt-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)]">
                  <BookPlus className="size-4" aria-hidden="true" />
                </span>
                <h2 className={cn(ROADMAP_MODAL_TITLE_CLASS, "truncate")}>Đưa vào Lesson</h2>
                <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                  {STEP_BADGE_LABEL[step]}
                </span>
              </div>
              <p className="line-clamp-1 pl-9 text-xs text-muted-foreground">
                {item.domain ? `${item.domain} · ` : ""}
                {item.title}
              </p>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={isSubmitting}
              onClick={handleClose}
              title="Đóng (Esc)"
              aria-label="Đóng"
              className="-mt-0.5 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </header>

          <div
            ref={bodyScrollRef}
            className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-5"
          >
            <RoadmapFormError message={errorMessage ?? ""} className="[overflow-wrap:anywhere]" />

            {step === "pick" && (
              <>
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground">Ý sẽ đưa vào</h3>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                        {selected.length}/{MAX_STATEMENTS}
                      </span>
                    </div>
                    {drafts.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={handleToggleAll}
                        className="h-7 px-2 text-xs font-normal text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        {allSelected ? "Bỏ chọn hết" : "Chọn tất cả"}
                      </Button>
                    )}
                  </div>

                  {drafts.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-5 text-center text-sm text-muted-foreground">
                      Bài tin này chưa có ý chính.
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {drafts.map((draft, index) => (
                        <StatementDraftCard
                          key={index}
                          draft={draft}
                          index={index}
                          onUpdate={updateDraft}
                        />
                      ))}
                    </ul>
                  )}
                </section>

                <section className="space-y-4 rounded-2xl border border-border bg-muted/30 p-3.5 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">Đích lưu Lesson</h3>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isMatching}
                      onClick={() => void handleMatchLessons()}
                      className="h-8 gap-1.5 rounded-full bg-card px-3 text-xs font-medium text-foreground hover:border-[var(--editorial-accent)]/60 cursor-pointer"
                    >
                      {isMatching ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="size-3.5 text-[var(--editorial-accent)]" aria-hidden="true" />
                      )}
                      <span>Gợi ý từ Abot</span>
                    </Button>
                  </div>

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
                          onClick={() => {
                            setErrorMessage(null);
                            setMode(value);
                          }}
                          className={cn(
                            "h-8 w-full justify-center rounded-full px-3 text-xs sm:text-sm transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
                            isActive
                              ? "bg-primary font-medium text-primary-foreground shadow-xs hover:bg-primary/95 hover:text-primary-foreground"
                              : "font-normal text-muted-foreground hover:bg-card/60 hover:text-foreground"
                          )}
                        >
                          {value === "create_lesson" ? "Tạo bài mới" : "Nối vào bài có sẵn"}
                        </Button>
                      );
                    })}
                  </div>

                  {advisorResult && (
                    <AdvisorMatchesPanel
                      advisorResult={advisorResult}
                      relatedLessonIds={relatedLessonIds}
                      onToggleRelated={toggleRelatedLesson}
                      onChooseAppend={(suggestedTopic, suggestedLessonId) => {
                        setMode("append_to_lesson");
                        handleTopicChange(suggestedTopic);
                        setLessonId(suggestedLessonId);
                      }}
                    />
                  )}

                  <div className="space-y-3.5">
                    <div className="space-y-1.5">
                      <RoadmapFieldLabel htmlFor={topicFieldId} required>
                        Topic
                      </RoadmapFieldLabel>
                      <div className="relative">
                        <select
                          id={topicFieldId}
                          value={topicSlug}
                          onChange={(e) => handleTopicChange(e.target.value)}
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
                    </div>

                    {mode === "create_lesson" ? (
                      <>
                        {/* SectionField has its own "Mục" label */}
                        <SectionField value={section} onChange={setSection} sections={sections} />

                        <div className="space-y-1.5">
                          <RoadmapFieldLabel htmlFor={titleFieldId} required>
                            Tiêu đề bài
                          </RoadmapFieldLabel>
                          <input
                            id={titleFieldId}
                            type="text"
                            value={title}
                            onChange={(e) => {
                              setErrorMessage(null);
                              setTitle(e.target.value);
                            }}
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
                                  onClick={() => setStatus(value)}
                                  className={cn(
                                    "h-8 gap-1.5 rounded-full px-3 text-xs transition-[background-color,border-color,color] duration-150 cursor-pointer",
                                    isSelectedStatus
                                      ? STATUS_ACTIVE_PILL_CLASS[value]
                                      : "border-border bg-background font-normal text-muted-foreground hover:bg-card hover:text-foreground"
                                  )}
                                >
                                  <StatusIcon className="size-3.5" aria-hidden />
                                  <span>{STATUS_LABEL[value]}</span>
                                </Button>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-1.5">
                        <RoadmapFieldLabel htmlFor={lessonFieldId} required>
                          Bài
                        </RoadmapFieldLabel>
                        <div className="relative">
                          <select
                            id={lessonFieldId}
                            value={lessonId}
                            onChange={(e) => {
                              setErrorMessage(null);
                              setLessonId(e.target.value);
                            }}
                            disabled={!topicSlug}
                            className={cn(
                              ROADMAP_INPUT_CLASS,
                              "appearance-none pr-9 text-base sm:text-sm cursor-pointer"
                            )}
                          >
                            <option value="">Chọn bài…</option>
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
                        {!topicSlug && (
                          <p className="text-xs text-muted-foreground">
                            Chọn Topic ở trên để tải danh sách bài.
                          </p>
                        )}
                        {topicSlug && !isLoading && lessons.length === 0 && (
                          <p className="text-xs text-muted-foreground">
                            Topic này chưa có bài nào — chuyển sang &ldquo;Tạo bài mới&rdquo;.
                          </p>
                        )}
                      </div>
                    )}

                    {isLoading && (
                      <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        <span>Đang tải dữ liệu Topic…</span>
                      </p>
                    )}
                  </div>
                </section>
              </>
            )}

            {step === "preview" && (
              <section aria-label="Xem trước" className="space-y-4">
                <div className="space-y-2.5 rounded-2xl border border-border bg-muted/30 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      {mode === "create_lesson" ? "Tạo bài mới" : "Nối vào bài có sẵn"}
                    </span>
                    {mode === "create_lesson" && <LessonStatusBadge status={status} />}
                  </div>

                  <p className="text-sm font-medium leading-relaxed text-foreground">
                    {mode === "create_lesson" && (
                      <>
                        {`Tạo bài "${title.trim()}" trong ${topicTitle}`}
                        {section.trim() ? ` › ${section.trim()}` : ""}
                        {` (${STATUS_LABEL[status]}).`}
                      </>
                    )}
                    {mode !== "create_lesson" && `Nối vào cuối bài "${lessonTitle}" trong ${topicTitle}.`}
                  </p>

                  {relatedLessonIds.length > 0 && advisorResult && (
                    <p className="text-xs text-muted-foreground">
                      Gắn thêm {relatedLessonIds.length} bài liên quan (relates).
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">Nội dung sẽ ghi</h3>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {selected.length} ý
                    </span>
                  </div>

                  <ol className="space-y-2">
                    {selected.map((draft, index) => {
                      const isEdited = draft.text.trim() !== draft.original;
                      return (
                        <li
                          key={index}
                          className="flex items-start gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5"
                        >
                          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--editorial-accent-soft)] text-xs font-semibold tabular-nums text-[var(--editorial-accent)]">
                            {index + 1}
                          </span>
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">
                              {draft.text.trim()}
                            </p>
                            {isEdited && (
                              <span className="inline-block rounded-md bg-[var(--editorial-accent-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--editorial-accent)]">
                                Đã chỉnh sửa
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>

                <div className="flex items-start gap-2 rounded-xl border border-border/80 bg-muted/20 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--editorial-accent)]" aria-hidden="true" />
                  <p>Mỗi câu giữ nguồn: {item.domain}. Chỉ Owner thấy nguồn trên trang bài.</p>
                </div>
              </section>
            )}

            {step === "done" && savedPath && (
              <section className="space-y-4 rounded-2xl border border-[var(--status-known-border)] bg-[var(--status-known-bg)]/45 p-6 text-center">
                <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-card text-[var(--status-known)] shadow-xs">
                  <CheckCircle2 className="size-6" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <p className="text-base font-semibold text-foreground">
                    Đã đưa {selected.length} ý vào Lesson.
                  </p>
                  <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {(mode === "create_lesson"
                      ? [topicTitle, section.trim(), title.trim()]
                      : [topicTitle, lessonTitle]
                    )
                      .filter(Boolean)
                      .join(" › ")}
                  </p>
                </div>
                <div>
                  <Link
                    data-slot="button"
                    href={savedPath}
                    className={cn(buttonVariants({ size: "lg" }), "px-5")}
                  >
                    <span>Mở bài</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </div>
              </section>
            )}
          </div>

          <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
            <span className="truncate text-xs tabular-nums text-muted-foreground">
              {step === "pick" && `${selected.length} ý đã chọn`}
              {step === "preview" && "Kiểm tra trước khi lưu"}
              {step === "done" && "Đã lưu provenance"}
            </span>

            <div className="flex shrink-0 items-center gap-2">
              {step === "pick" && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleClose}
                    className="h-9 px-3 text-sm font-normal text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Huỷ
                  </Button>
                  <Button
                    type="button"
                    disabled={!canContinue}
                    onClick={() => {
                      setErrorMessage(null);
                      goToStep("preview");
                    }}
                    className="h-9 px-3.5 text-sm font-medium cursor-pointer"
                  >
                    Xem trước
                  </Button>
                </>
              )}
              {step === "preview" && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isSubmitting}
                    onClick={() => goToStep("pick")}
                    className="h-9 px-3 text-sm font-normal text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Quay lại
                  </Button>
                  <Button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleSave()}
                    className="h-9 gap-1.5 px-3.5 text-sm font-medium cursor-pointer"
                  >
                    {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                    Lưu vào Lesson
                  </Button>
                </>
              )}
              {step === "done" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleClose}
                  className="h-9 px-3.5 text-sm font-medium cursor-pointer"
                >
                  Đóng
                </Button>
              )}
            </div>
          </footer>
        </div>
      </Sheet>
    </>
  );
}
