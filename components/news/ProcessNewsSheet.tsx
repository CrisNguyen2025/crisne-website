"use client";

import React, { useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Archive, ArrowLeft, ArrowRight, Check, Loader2, X } from "lucide-react";
import type { NewsItemDto, NewsSourceDto } from "@/lib/news/schemas";
import type { DraftSectionInput } from "@/lib/provenance/lesson-merge";
import type {
  KnowledgeRelationType,
  MatchLessonCandidateDto,
} from "@/lib/provenance/relations";
import { MAX_BATCH_SOURCES, type RelatedLessonLinkInput } from "@/lib/provenance/schemas";
import {
  deriveLessonTitle,
  detectMixedTopics,
  pickMajorityTarget,
  prepareBatchStatementDrafts,
  type StatementDraft,
} from "@/lib/provenance/statement-dedupe";
import { markRoadmapRefreshPending } from "@/lib/roadmap/pending-write";
import type { LessonStatus } from "@/lib/roadmap/status";
import type { ChecklistItem, RoadmapMeta } from "@/lib/roadmap/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ROADMAP_MODAL_TITLE_CLASS } from "@/components/roadmap/RoadmapFormPrimitives";
import * as newsService from "@/logic/news/newsService";
import * as roadmapService from "@/logic/roadmap/roadmapService";
import {
  type DraftChangePayload,
  type DraftSkippedItem,
  LessonDraftPreview,
} from "./LessonDraftPreview";
import { ArchiveStep } from "./process/ArchiveStep";
import {
  ProcessErrorBanner,
  ShortlistClusterStep,
  ShortlistToolbar,
} from "./process/ShortlistClusterStep";
import { SynthesizeStep } from "./process/SynthesizeStep";
import {
  buildClusterCards,
  buildClusterPills,
  buildSynthesizeRequest,
  buildSynthesizeSources,
  buildUniqueRelatedCandidates,
  findZeroStatementItems,
  pickAutoCheckedAbotIds,
  type ProcessStep,
  resolveDefaultCompactSummary,
  resolveDefaultTopicFromSources,
  sortSavedItemsByAbotPriority,
  STEP_META,
  type TargetMode,
  validateSynthesisForm,
} from "./process/types";
import { useProcessSession } from "./process/useProcessSession";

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
  const savedIdSet = useMemo(() => new Set(savedItems.map((it) => it.id)), [savedItems]);
  const {
    matchByItemId,
    processedCount,
    hasStaleMatches,
    setMatchByItemId,
    recordProcessedIds,
  } = useProcessSession(savedIdSet);

  // Starts closed so a sheet mounted already open still applies initialItemIds below
  const [prevOpen, setPrevOpen] = useState(false);
  const [step, setStep] = useState<ProcessStep>("shortlist");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [shortlistViewMode, setShortlistViewMode] = useState<"clusters" | "flat">("clusters");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingRowId, setDeletingRowId] = useState<string | null>(null);
  const [isMatching, setIsMatching] = useState(false);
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
    statementSourceById: Record<string, string>;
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
    statementSourceById: {},
    rawStatements: [],
  });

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
  const [relatedLessons, setRelatedLessons] = useState<RelatedLessonLinkInput[]>([]);
  const [draftsByItemId, setDraftsByItemId] = useState<Record<string, StatementDraft[]>>({});
  const [autoFilteredCount, setAutoFilteredCount] = useState(0);
  const [compactByItemId, setCompactByItemId] = useState<Record<string, string>>({});
  const [archiveZeroItems, setArchiveZeroItems] = useState(true);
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

  const validSelectedIds = useMemo(
    () => selectedIds.filter((id) => savedIdSet.has(id)),
    [savedIdSet, selectedIds]
  );
  const selectedItems = useMemo(() => {
    const picked = new Set(validSelectedIds);
    return orderedSavedItems.filter((it) => picked.has(it.id));
  }, [orderedSavedItems, validSelectedIds]);

  const hasClusters = Object.keys(matchByItemId).length > 0;
  const clusterPills = useMemo(
    () => buildClusterPills(orderedSavedItems, matchByItemId),
    [matchByItemId, orderedSavedItems]
  );
  const clusterCards = useMemo(
    () => (hasClusters ? buildClusterCards(orderedSavedItems, matchByItemId) : []),
    [hasClusters, matchByItemId, orderedSavedItems]
  );
  const mixedTopicsWarning = useMemo(
    () => detectMixedTopics(selectedItems, matchByItemId),
    [matchByItemId, selectedItems]
  );
  const relatedCandidates = useMemo(
    () => buildUniqueRelatedCandidates(selectedItems, matchByItemId),
    [matchByItemId, selectedItems]
  );
  const zeroStatementItems = useMemo(
    () => findZeroStatementItems(selectedItems, draftsByItemId),
    [draftsByItemId, selectedItems]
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
      const targetIds =
        hasStaleMatches || pendingIds.length === 0 ? savedItems.map((it) => it.id) : pendingIds;
      const res = await newsService.matchNewsBatchLessons(targetIds);
      const mergedMatches = { ...matchByItemId, ...res.results };
      setMatchByItemId(mergedMatches);
      setShortlistViewMode("clusters");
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

  const handleOpenArchiveStepFor = (targetIds: string[]) => {
    const pickedSet = new Set(targetIds);
    const targetItems = orderedSavedItems.filter((it) => pickedSet.has(it.id));
    if (targetItems.length === 0) return;
    setSelectedIds(targetIds);
    setErrorMessage(null);
    setShowFieldErrors(false);
    setArchiveZeroItems(true);
    prepareCompactDrafts(targetItems);
    setStep("archive");
    scrollToTop();
  };

  const canOpenSynthesize =
    selectedItems.length > 0 && !hasNonReadySelected && !hasTooManyForLesson;

  const prepareSynthesizeStepFor = (targetIds: string[]) => {
    const pickedSet = new Set(targetIds);
    const targetItems = orderedSavedItems.filter((it) => pickedSet.has(it.id));
    if (
      targetItems.length === 0 ||
      targetItems.length > MAX_BATCH_SOURCES ||
      targetItems.some((it) => it.ingestStatus !== "ready")
    ) {
      return;
    }

    setSelectedIds(targetIds);
    setErrorMessage(null);
    setShowFieldErrors(false);
    setArchiveZeroItems(true);
    prepareCompactDrafts(targetItems);

    const prepared = prepareBatchStatementDrafts(targetItems, draftsByItemId);
    setDraftsByItemId((prev) => ({ ...prev, ...prepared.draftsByItemId }));
    setAutoFilteredCount(prepared.autoFilteredCount);

    const target = pickMajorityTarget(targetItems, matchByItemId);
    const sourceDefaultTopicSlug =
      target.mode === "create_lesson" && !target.topicSlug
        ? resolveDefaultTopicFromSources(targetItems, sources)
        : "";
    const resolvedTopicSlug = target.topicSlug || sourceDefaultTopicSlug;
    setMode(target.mode);
    setTopicMode(resolvedTopicSlug ? "existing" : target.topicMode);
    setTopicSlug(resolvedTopicSlug);
    setNewTopicTitle(target.newTopicTitle);
    setSection(target.section);
    setLessonId(target.lessonId);
    setTitle(deriveLessonTitle(targetItems, matchByItemId));
    setStatus("target");
    setRelatedLessons([]);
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

  const openInitialStep = useEffectEvent(() => {
    if (initialStep === "synthesize" && canOpenSynthesize) {
      prepareSynthesizeStepFor(validSelectedIds);
    }
  });

  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot "open on step 2" request from the parent's long-press event, same handler as the button; needs the selection applied by the previous render
    if (open) openInitialStep();
  }, [open]);

  const updateItemDraft = (itemId: string, index: number, patch: Partial<StatementDraft>) => {
    setDraftsByItemId((prev) => ({
      ...prev,
      [itemId]: (prev[itemId] ?? []).map((d, idx) => (idx === index ? { ...d, ...patch } : d)),
    }));
  };

  const handleKeepMainStatementsOnly = () => {
    setDraftsByItemId((prev) => {
      const next = { ...prev };
      for (const item of selectedItems) {
        next[item.id] = (next[item.id] ?? []).map((d) => ({
          ...d,
          isSelected: d.kind !== "caveat" && !d.isLowSignal && !d.duplicateOfTitle,
        }));
      }
      return next;
    });
  };

  const handleClearAllStatements = () => {
    setDraftsByItemId((prev) => {
      const next = { ...prev };
      for (const item of selectedItems) {
        next[item.id] = (next[item.id] ?? []).map((d) => ({ ...d, isSelected: false }));
      }
      return next;
    });
  };

  const finishBatchSuccess = (
    processedIds: string[],
    message: string,
    catalogChanged = false
  ) => {
    const processedSet = new Set(processedIds);
    const remainingCount = savedItems.filter((it) => !processedSet.has(it.id)).length;
    recordProcessedIds(processedIds, remainingCount > 0, catalogChanged);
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

  const formatCreateSuccessMessage = (
    integratedCount: number,
    extraArchivedCount: number,
    extraFailedCount: number,
    relocatedSections?: string[]
  ): string => {
    const relocatedNotice =
      relocatedSections && relocatedSections.length > 0
        ? ` Mục ${relocatedSections.join(", ")} đã đổi tên, đoạn mới được đặt ở cuối bài.`
        : "";
    if (extraArchivedCount > 0) {
      return `Đã tổng hợp ${integratedCount} bài vào Lesson & nén thêm ${extraArchivedCount} bài trùng ý sang Lưu trữ.${relocatedNotice}`;
    }
    if (extraFailedCount > 0) {
      return `Đã tổng hợp ${integratedCount} bài vào Lesson (${extraFailedCount} bài trùng ý chưa nén xong sang Lưu trữ).${relocatedNotice}`;
    }
    return `Đã tổng hợp ${integratedCount} bài vào Lesson & chuyển sang Lưu trữ.${relocatedNotice}`;
  };

  const handleSynthesizeResult = (
    result: Awaited<ReturnType<typeof newsService.processNewsBatch>>,
    sourcesPayload: ReturnType<typeof buildSynthesizeSources>,
    extraArchivedIds: string[] = [],
    extraFailedCount = 0
  ) => {
    if (result.kind === "created") {
      markRoadmapRefreshPending();
      const integratedIds = sourcesPayload.map((s) => s.newsItemId);
      const message = formatCreateSuccessMessage(
        integratedIds.length,
        extraArchivedIds.length,
        extraFailedCount,
        result.relocatedSections
      );
      finishBatchSuccess([...integratedIds, ...extraArchivedIds], message, true);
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

  const collectFlatStatements = (
    sourcesPayload: ReturnType<typeof buildSynthesizeSources>
  ) => {
    const domainById = new Map(selectedItems.map((it) => [it.id, it.domain]));
    const flatStatements: Array<{ id: string; newsItemId: string; text: string }> = [];
    const statementTextById: Record<string, string> = {};
    const statementSourceById: Record<string, string> = {};
    for (const src of sourcesPayload) {
      const sourceDomain = domainById.get(src.newsItemId) ?? "";
      for (const st of src.statements) {
        const id = st.statementId!;
        flatStatements.push({ id, newsItemId: src.newsItemId, text: st.text });
        statementTextById[id] = st.text;
        if (sourceDomain) statementSourceById[id] = sourceDomain;
      }
    }
    return { flatStatements, statementTextById, statementSourceById };
  };

  const buildOriginalBlockTextMap = (sectionsInput: DraftSectionInput[]) => {
    const originalBlockTextByKey: Record<string, string> = {};
    let totalBlocks = 0;
    for (const sec of sectionsInput) {
      for (const blk of sec.blocks) {
        totalBlocks += 1;
        const baseText =
          blk.kind === "bullet_list" && blk.items && blk.items.length > 0
            ? blk.items.join("\n")
            : blk.text.trim();
        originalBlockTextByKey[blk.statementIds.join(",")] = baseText;
      }
    }
    return { originalBlockTextByKey, totalBlocks };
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

    const { flatStatements, statementTextById, statementSourceById } =
      collectFlatStatements(sourcesPayload);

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
      const { originalBlockTextByKey, totalBlocks } = buildOriginalBlockTextMap(
        response.draft.sections
      );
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
        statementSourceById,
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
        statementSourceById,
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
      relatedLessons,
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
    let extraArchivedIds: string[] = [];
    let extraFailedCount = 0;
    if (result.kind === "created" && archiveZeroItems && zeroStatementItems.length > 0) {
      try {
        await newsService.archiveNewsItems(
          zeroStatementItems.map((it) => ({
            newsItemId: it.id,
            compactSummary: (compactByItemId[it.id] ?? resolveDefaultCompactSummary(it)).trim(),
          }))
        );
        extraArchivedIds = zeroStatementItems.map((it) => it.id);
      } catch {
        extraFailedCount = zeroStatementItems.length;
      }
    }
    setIsSubmitting(false);
    handleSynthesizeResult(result, sourcesPayload, extraArchivedIds, extraFailedCount);
  };

  const stepMeta = STEP_META[step];

  const handleUpdateCompact = (itemId: string, value: string) =>
    setCompactByItemId((prev) => ({ ...prev, [itemId]: value }));

  const handleToggleRelated = (cand: MatchLessonCandidateDto) =>
    setRelatedLessons((prev) => {
      if (prev.some((item) => item.lessonId === cand.lessonId)) {
        return prev.filter((item) => item.lessonId !== cand.lessonId);
      }
      return [
        ...prev,
        {
          lessonId: cand.lessonId,
          type: cand.contradictionWarning ? "contradicts" : "relates",
        },
      ];
    });

  const handleChangeRelatedType = (targetId: string, nextType: KnowledgeRelationType) =>
    setRelatedLessons((prev) =>
      prev.map((item) => (item.lessonId === targetId ? { ...item, type: nextType } : item))
    );

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      side="right"
      swipeToClose={!isSubmitting && !deletingRowId}
      label="Process tuần"
      className="roadmap-theme touch-pan-y sm:max-w-2xl lg:max-w-4xl"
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
            processedCount={processedCount}
            allSelected={allSelected}
            isMatching={isMatching}
            hasClusters={hasClusters}
            hasStaleMatches={hasStaleMatches}
            viewMode={shortlistViewMode}
            clusterPills={clusterPills}
            mixedTopicsWarning={mixedTopicsWarning}
            onSuggest={() => void handleAbotSuggest()}
            onToggleAll={handleToggleAll}
            onSelectCluster={setSelectedIds}
            onToggleViewMode={() =>
              setShortlistViewMode((prev) => (prev === "clusters" ? "flat" : "clusters"))
            }
          />
        )}

        <ProcessErrorBanner message={errorMessage} onDismiss={() => setErrorMessage(null)} />

        <div
          ref={bodyScrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
        >
          {step === "shortlist" && (
            <ShortlistClusterStep
              savedItems={orderedSavedItems}
              clusterCards={clusterCards}
              showClusterCards={hasClusters && shortlistViewMode === "clusters"}
              validSelectedIds={validSelectedIds}
              matchByItemId={matchByItemId}
              confirmDeleteId={confirmDeleteId}
              deletingRowId={deletingRowId}
              onToggleItem={toggleItemSelection}
              onConfirmDelete={setConfirmDeleteId}
              onDeleteRow={(item) => void handleDeleteRow(item)}
              onProcessCluster={(ids) => prepareSynthesizeStepFor(ids)}
              onArchiveCluster={(ids) => handleOpenArchiveStepFor(ids)}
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
              zeroStatementCount={zeroStatementItems.length}
              archiveZeroItems={archiveZeroItems}
              onArchiveZeroItemsChange={setArchiveZeroItems}
              relatedCandidates={relatedCandidates}
              relatedLessons={relatedLessons}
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
              onKeepMainStatementsOnly={handleKeepMainStatementsOnly}
              onClearAllStatements={handleClearAllStatements}
              onToggleRelated={handleToggleRelated}
              onChangeRelatedType={handleChangeRelatedType}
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
              statementSourceById={draftState.statementSourceById}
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
          onOpenArchive={() => handleOpenArchiveStepFor(validSelectedIds)}
          onOpenSynthesize={() => prepareSynthesizeStepFor(validSelectedIds)}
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
