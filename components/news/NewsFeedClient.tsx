"use client";

import {
  ShelfTools,
  useNewsLifecycle,
  restoreOptions,
  versionOptions,
  useShelfFilter,
} from "./NewsLifecycle";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { cn, prefersReducedMotion } from "@/lib/utils";
import { debounce, parseAsString, parseAsStringLiteral, useQueryState } from "nuqs";
import {
  CheckCheck,
  CheckSquare,
  CircleAlert,
  Inbox,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { NEWS_CONTENT_TYPE_TAGS } from "@/lib/news/content-type";
import type {
  BulkNewsActionType,
  IngestStatus,
  NewsContentTypeTag,
  NewsFeedQueryParams,
  NewsFeedResponseDto,
  NewsFeedSort,
  NewsFeedView,
  NewsItemDto,
  NewsOrigin,
  NewsSourceDto,
  NewsWorkerHealthDto,
  ReadState,
  SignalLevel,
} from "@/lib/news/schemas";
import { matchNewsItemToOwnerTech } from "@/lib/news/techstack-watch";
import * as newsService from "@/logic/news/newsService";
import {
  buildThumbPreloadWindow,
  preloadNewsThumbnails,
} from "@/lib/news/thumbnail-cache";
import { Button } from "@/components/ui/button";
import { FloatingMenuBubble } from "@/components/ui/floating-menu-bubble";
import { useToast } from "@/components/ui/toast";
import { SwipeBackNavigator } from "@/components/ui/swipe-back-navigator";
import { MobileNewsDrawer } from "./MobileNewsDrawer";
import { NewsBottomStatusDock } from "./NewsBottomStatusDock";
import { NewsBulkActionBar } from "./NewsBulkActionBar";
import { NewsCard, type NewsCardTopicBadge } from "./NewsCard";
import { NewsCompactCard } from "./NewsCompactCard";
import { NewsStoryClusterItem } from "./NewsStoryClusterItem";
import { groupNewsItemsByStory } from "./news-story-clusters";
import type { NewsDismissStage, NewsSaveStage } from "./NewsDecisionBar";
import { NewsFeedHeader } from "./NewsFeedHeader";
import {
  NewsFilterSheet,
  type SourceTopicFilterOption,
  buildSourceTopicFilterOptions,
} from "./NewsFilterSheet";
import { NewsLeftSidebar } from "./NewsLeftSidebar";
import {
  NewsReaderPanel,
  NewsReaderSkeleton,
  type ReaderNavigationMeta,
  toSafeHttpHref,
} from "./NewsReaderPanel";
import { NewsShortcutsDialog } from "./NewsShortcutsDialog";
import { NewsFeedListSkeleton } from "./NewsSkeletons";
import { ProcessNewsSheet } from "./ProcessNewsSheet";
import { QuickPasteDialog } from "./QuickPasteDialog";
import { SourcesManagerSheet } from "./SourcesManagerSheet";
import { useNewsFeedShortcuts, type DoubleArrowKey } from "./hooks/useNewsFeedShortcuts";
import {
  EXTRA_VIEW_LABELS,
  getWorkerStatusMeta,
  INGEST_STATUS_LABELS,
  ORIGIN_OPTIONS,
  SIGNAL_LEVEL_LABELS,
  SORT_VALUES,
  TAB_VIEWS,
  VIEW_VALUES,
} from "./news-feed-constants";

interface NewsFeedClientProps {
  initialData: NewsFeedResponseDto;
  initialParams: {
    view: NewsFeedView;
    origin?: NewsOrigin;
    tag?: string;
    contentType?: NewsContentTypeTag;
    signalLevel?: SignalLevel;
    readState?: ReadState;
    sourceId?: string;
    topicSlug?: string;
    ingestStatus?: IngestStatus;
    q?: string;
    sort: NewsFeedSort;
  };
  initialItemId?: string;
  initialSources?: NewsSourceDto[];
  initialTopics?: import("@/lib/news/schemas").NewsTopicOptionDto[];
  initialDetectedTech?: string[];
  initialSourcesOpen?: boolean;
  initialWorkerHealth?: NewsWorkerHealthDto;
  workerConfigured?: boolean;
}

const DEFAULT_PAGE_LIMIT = 60;
const AUTO_LOAD_MORE_THRESHOLD = 5;
const SAVE_CONFIRM_BEAT_MS = 200;
const SAVE_EXIT_MS = 185;
const DISMISS_EXIT_MS = 170;
const SAVE_ENTER_CLEAR_MS = 480;
const SWITCH_SKELETON_DELAY_MS = 180;
const ARRIVAL_HIGHLIGHT_MS = 850;
const EMPTY_ID_SET = new Set<string>();

function waitForSaveStep(ms: number): Promise<void> {
  if (ms <= 0 || prefersReducedMotion()) return Promise.resolve();
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

const EMPTY_MESSAGES: Partial<Record<NewsFeedView, { title: string; hint: string }>> = {
  inbox: {
    title: "Hộp đã trống",
    hint: "Không còn bài nào chờ xử lý. Share link từ điện thoại hoặc dán link để thêm.",
  },
  saved: {
    title: "Chưa lưu bài nào",
    hint: "Bấm Lưu ở bài viết để giữ lại đọc sau hoặc tổng hợp cuối tuần.",
  },
  savedArchived: {
    title: "Chưa có bài lưu trữ",
    hint: "Process các bài Đã lưu cuối tuần để tổng hợp vào Lesson hoặc nén gọn vào đây.",
  },
  dismissed: {
    title: "Chưa bỏ qua bài nào",
    hint: "Bài đã bỏ qua tự xoá sau 14 ngày. Mở bài và bấm Lưu để giữ thẳng vào Đã lưu.",
  },
  queue: { title: "Hàng đợi đang trống", hint: "Mọi link đã được xử lý xong." },
};

const WIDE_QUERY = "(min-width: 1280px)";

function subscribeWide(onChange: () => void) {
  const media = window.matchMedia(WIDE_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** True from the xl breakpoint, where list and reader sit side by side. */
function useIsWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true
  );
}

function useDelayedFlag(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  const immediate = active && typeof window !== "undefined" && prefersReducedMotion();

  if ((!active || immediate) && elapsed) {
    setElapsed(false);
  }

  useEffect(() => {
    if (!active || immediate) return;
    const timer = window.setTimeout(() => {
      setElapsed(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [active, delayMs, immediate]);

  return active && (immediate || elapsed);
}

function serializeParams(params: NewsFeedQueryParams): string {
  return [
    params.view ?? "inbox",
    params.origin ?? "",
    params.tag ?? "",
    params.contentType ?? "",
    params.signalLevel ?? "",
    params.readState ?? "",
    params.sourceId ?? "",
    params.ingestStatus ?? "",
    params.q ?? "",
    params.sort ?? "latest",
    String(params.limit ?? DEFAULT_PAGE_LIMIT),
    params.topicSlug ?? "",
    params.shelf ?? "",
    params.archivedFrom ?? "",
    params.archivedTo ?? "",
  ].join("|");
}

function normalizeOptionalFilter(raw: string): string | undefined {
  const trimmed = raw.trim();
  return trimmed || undefined;
}



function resolveScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "smooth";
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function parseValidOrigin(origin: string): NewsOrigin | undefined {
  if (origin === "cron" || origin === "share" || origin === "manual" || origin === "gmail") {
    return origin;
  }
  return undefined;
}

function parseValidReadState(raw: string): ReadState | undefined {
  if (raw === "unread" || raw === "read") return raw;
  return undefined;
}

function parseValidSignalLevel(raw: string): SignalLevel | undefined {
  if (raw === "high" || raw === "medium" || raw === "low") return raw;
  return undefined;
}

function parseValidIngestStatus(raw: string): IngestStatus | undefined {
  if (
    raw === "queued" ||
    raw === "processing" ||
    raw === "ready" ||
    raw === "partial" ||
    raw === "failed"
  ) {
    return raw;
  }
  return undefined;
}

function resolveEmptyMessage(
  view: NewsFeedView,
  hasSearchOrFilter: boolean
): { title: string; hint: string } {
  if (hasSearchOrFilter) {
    return { title: "Không tìm thấy bài nào khớp bộ lọc", hint: "Đổi từ khoá hoặc xoá bộ lọc." };
  }
  return EMPTY_MESSAGES[view] ?? { title: "Chưa có bài nào ở đây", hint: "Đổi tab để xem bài khác." };
}

type NewsItemPatch = Parameters<typeof newsService.updateNewsItem>[1];

function buildToggleSaveAction(item: NewsItemDto): {
  patch: NewsItemPatch;
  nextSaved: boolean;
} {
  if (item.archivedAt && item.isSaved) return { patch: { isArchived: false }, nextSaved: true };
  const nextSaved = !(item.isSaved && item.reviewStatus !== "dismissed");
  const patch =
    nextSaved && item.reviewStatus === "dismissed"
      ? { isSaved: true, reviewStatus: "published" as const }
      : { isSaved: nextSaved };
  return { patch, nextSaved };
}

function findNeighbourItem(items: NewsItemDto[], itemId: string): NewsItemDto | null {
  const index = items.findIndex((row) => row.id === itemId);
  return items[index + 1] ?? items[index - 1] ?? null;
}

function resolveNextReaderNeighbour(
  currentItems: NewsItemDto[],
  fallbackNeighbour: NewsItemDto | null,
  itemId: string
): NewsItemDto | null {
  if (fallbackNeighbour && currentItems.some((row) => row.id === fallbackNeighbour.id)) {
    return fallbackNeighbour;
  }
  if (currentItems.some((row) => row.id === itemId)) {
    return findNeighbourItem(currentItems, itemId);
  }
  return currentItems[0] ?? null;
}

function isPendingStatus(status: NewsItemDto["ingestStatus"]): boolean {
  return status === "queued" || status === "processing";
}

function detectFeedArrivals(
  prevItems: NewsItemDto[],
  nextItems: NewsItemDto[]
): { freshIds: string[]; readyIds: string[] } {
  const prevById = new Map(prevItems.map((row) => [row.id, row]));
  const freshIds: string[] = [];
  const readyIds: string[] = [];

  for (const row of nextItems) {
    const prev = prevById.get(row.id);
    if (!prev) {
      freshIds.push(row.id);
      continue;
    }
    if (isPendingStatus(prev.ingestStatus) && row.ingestStatus === "ready") {
      readyIds.push(row.id);
    }
  }

  return {
    freshIds: freshIds.length <= 5 ? freshIds : [],
    readyIds,
  };
}

function classifyTriageBucket(
  item: NewsItemDto
): "inbox" | "saved" | "savedArchived" | "dismissed" {
  if (item.reviewStatus === "dismissed") return "dismissed";
  if (!item.isSaved) return "inbox";
  return item.archivedAt ? "savedArchived" : "saved";
}

function itemMatchesView(item: NewsItemDto, view: NewsFeedView): boolean {
  if (view === "inbox") return classifyTriageBucket(item) === "inbox";
  if (view === "saved") return classifyTriageBucket(item) === "saved";
  if (view === "staged") {
    return classifyTriageBucket(item) === "saved" && Boolean(item.summaryMeta?.ideStage);
  }
  if (view === "savedArchived") return classifyTriageBucket(item) === "savedArchived";
  if (view === "dismissed") return classifyTriageBucket(item) === "dismissed";
  if (view === "done") return item.isSaved || item.reviewStatus === "dismissed";
  if (view === "unread") return item.reviewStatus === "published" && item.readState === "unread";
  if (view === "draft") return item.reviewStatus === "draft";
  return true;
}

/** Apply an item patch immediately to visible list and tab counters before API confirmation. */
function applyOptimisticFeedPatch(
  prev: NewsFeedResponseDto,
  view: NewsFeedView,
  itemId: string,
  patch: NewsItemPatch,
  fallbackItem?: NewsItemDto
): NewsFeedResponseDto {
  const existing =
    prev.items.find((row) => row.id === itemId) ??
    (fallbackItem?.id === itemId ? fallbackItem : undefined);
  if (!existing) return prev;

  let nextArchivedAt = existing.archivedAt;
  if (patch.isArchived !== undefined) {
    nextArchivedAt = patch.isArchived ? existing.archivedAt ?? new Date().toISOString() : null;
  } else if (patch.isSaved === false || patch.reviewStatus === "dismissed") {
    nextArchivedAt = null;
  }
  const updated: NewsItemDto = { ...existing, ...patch, archivedAt: nextArchivedAt };
  const nextItems = itemMatchesView(updated, view)
    ? prev.items.map((row) => (row.id === itemId ? updated : row))
    : prev.items.filter((row) => row.id !== itemId);

  const nextCounts = { ...prev.counts };
  const prevBucket = classifyTriageBucket(existing);
  const nextBucket = classifyTriageBucket(updated);
  if (prevBucket !== nextBucket) {
    nextCounts[prevBucket] = Math.max(0, nextCounts[prevBucket] - 1);
    nextCounts[nextBucket] += 1;
    nextCounts.done = nextCounts.saved + nextCounts.savedArchived + nextCounts.dismissed;
  }
  if (existing.readState !== updated.readState && updated.reviewStatus === "published") {
    const unreadDelta = updated.readState === "unread" ? 1 : -1;
    nextCounts.unread = Math.max(0, nextCounts.unread + unreadDelta);
  }

  return { ...prev, items: nextItems, counts: nextCounts };
}

function patchFeedReadState(
  feed: NewsFeedResponseDto,
  feedKey: string,
  itemId: string,
  nextState: ReadState,
  unreadDelta: number
): NewsFeedResponseDto {
  const [keyView, , , , keyReadState] = feedKey.split("|");
  const shouldDropRead =
    nextState === "read" && (keyView === "unread" || keyReadState === "unread");
  const hasItem = feed.items.some((row) => row.id === itemId);
  if (!hasItem && unreadDelta === 0) return feed;

  let nextItems = feed.items;
  if (hasItem) {
    nextItems = shouldDropRead
      ? feed.items.filter((row) => row.id !== itemId)
      : feed.items.map((row) =>
          row.id === itemId ? { ...row, readState: nextState } : row
        );
  }

  const nextCounts =
    unreadDelta !== 0
      ? { ...feed.counts, unread: Math.max(0, feed.counts.unread + unreadDelta) }
      : feed.counts;

  return { ...feed, items: nextItems, counts: nextCounts };
}



type ClearableFilterField =
  | "readState"
  | "origin"
  | "contentType"
  | "signalLevel"
  | "tag"
  | "sourceId"
  | "topicSlug"
  | "ingestStatus"
  | "sort";

function buildActiveFilterChips({
  origin,
  validReadState,
  validContentType,
  validSignalLevel,
  tag,
  sourceId,
  sourceName,
  topicSlug,
  topicTitle,
  validIngestStatus,
  sort,
  onClearField,
}: {
  origin: string;
  validReadState: ReadState | undefined;
  validContentType: NewsContentTypeTag | undefined;
  validSignalLevel?: SignalLevel;
  tag: string;
  sourceId: string;
  sourceName?: string;
  topicSlug: string;
  topicTitle?: string;
  validIngestStatus: IngestStatus | undefined;
  sort: NewsFeedSort;
  onClearField: (field: ClearableFilterField) => void;
}): { key: string; label: string; onClear: () => void }[] {
  const chips: { key: string; label: string; onClear: () => void }[] = [];
  if (validReadState === "unread") {
    chips.push({ key: "readState", label: "Chưa đọc", onClear: () => onClearField("readState") });
  }
  if (validSignalLevel) {
    chips.push({
      key: "signalLevel",
      label: SIGNAL_LEVEL_LABELS[validSignalLevel],
      onClear: () => onClearField("signalLevel"),
    });
  }
  if (origin) {
    const label = ORIGIN_OPTIONS.find((item) => item.value === origin)?.label ?? origin;
    chips.push({ key: "origin", label, onClear: () => onClearField("origin") });
  }
  if (topicSlug) {
    chips.push({
      key: "topicSlug",
      label: topicTitle ? `Topic: ${topicTitle}` : `Topic: #${topicSlug}`,
      onClear: () => onClearField("topicSlug"),
    });
  }
  if (sourceId) {
    chips.push({
      key: "sourceId",
      label: sourceName || "Nguồn RSS",
      onClear: () => onClearField("sourceId"),
    });
  }
  if (validIngestStatus) {
    chips.push({
      key: "ingestStatus",
      label: INGEST_STATUS_LABELS[validIngestStatus] ?? validIngestStatus,
      onClear: () => onClearField("ingestStatus"),
    });
  }
  if (validContentType) {
    const label =
      NEWS_CONTENT_TYPE_TAGS.find((item) => item.tag === validContentType)?.label ?? validContentType;
    chips.push({ key: "contentType", label, onClear: () => onClearField("contentType") });
  }
  if (tag) {
    chips.push({ key: "tag", label: `#${tag}`, onClear: () => onClearField("tag") });
  }
  if (sort === "curated_first") {
    chips.push({ key: "sort", label: "Ưu tiên tự chọn", onClear: () => onClearField("sort") });
  } else if (sort === "published_desc") {
    chips.push({ key: "sort", label: "Ngày xuất bản", onClear: () => onClearField("sort") });
  }
  return chips;
}

function SelectionModeToggleButton({
  selectionMode,
  onToggle,
}: {
  selectionMode?: boolean;
  onToggle?: () => void;
}) {
  if (!onToggle) return null;
  return (
    <Button
      type="button"
      variant={selectionMode ? "default" : "ghost"}
      size="xs"
      onClick={onToggle}
      aria-pressed={selectionMode}
      className="h-7 shrink-0 gap-1 px-2 text-xs font-medium cursor-pointer"
    >
      <CheckSquare className="size-3.5" aria-hidden="true" />
      <span>{selectionMode ? "Đang chọn" : "Chọn nhiều"}</span>
    </Button>
  );
}

function NewsSavedContextStrip({
  savedCount,
  canSelect,
  selectionMode,
  onToggleSelectionMode,
  onOpenProcess,
}: {
  savedCount: number;
  canSelect: boolean;
  selectionMode?: boolean;
  onToggleSelectionMode?: () => void;
  onOpenProcess: () => void;
}) {
  return (
    <div className="mx-auto hidden w-full max-w-3xl shrink-0 px-4 pt-3.5 pb-1 sm:px-6 lg:block xl:max-w-none xl:px-3.5">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--editorial-accent)]/25 bg-[var(--editorial-accent-soft)] px-4 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--editorial-accent)]">
            Hàng đợi cuối tuần · {savedCount} bài
          </p>
          <p className="truncate text-xs text-muted-foreground">
            Gom vào Lesson hoặc nén Lưu trữ
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {canSelect && (
            <SelectionModeToggleButton
              selectionMode={selectionMode}
              onToggle={onToggleSelectionMode}
            />
          )}
          <Button
            type="button"
            size="sm"
            onClick={onOpenProcess}
            className="h-9 shrink-0 gap-1.5 rounded-full px-3.5 text-xs font-semibold cursor-pointer"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>Process tuần</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

function NewsUnreadContextStrip({
  unreadInListCount,
  canSelect,
  selectionMode,
  isMarkingRead,
  onToggleSelectionMode,
  onMarkAllRead,
}: {
  unreadInListCount: number;
  canSelect: boolean;
  selectionMode?: boolean;
  isMarkingRead: boolean;
  onToggleSelectionMode?: () => void;
  onMarkAllRead: () => void;
}) {
  return (
    <div className="mx-auto hidden w-full max-w-3xl shrink-0 items-center justify-between gap-2 px-4 pt-3.5 pb-1 text-xs sm:px-6 lg:flex xl:max-w-none xl:px-3.5">
      <span className="font-semibold uppercase tracking-wider text-muted-foreground tabular-nums">
        Chờ xử lý · {unreadInListCount} tin chưa đọc
      </span>
      <div className="flex shrink-0 items-center gap-1">
        {canSelect && (
          <SelectionModeToggleButton
            selectionMode={selectionMode}
            onToggle={onToggleSelectionMode}
          />
        )}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={isMarkingRead}
          onClick={onMarkAllRead}
          className="h-7 gap-1 px-2 text-xs font-medium text-primary hover:text-primary cursor-pointer"
        >
          {isMarkingRead ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <CheckCheck className="size-3.5" aria-hidden="true" />
          )}
          <span>Đánh dấu đã đọc</span>
        </Button>
      </div>
    </div>
  );
}

function NewsViewContextStrip({
  view,
  savedCount,
  unreadInListCount,
  partialCount,
  hasItems,
  isMarkingRead,
  isReingestingBlocked,
  selectionMode,
  onToggleSelectionMode,
  onOpenProcess,
  onMarkAllRead,
  onReingestBlocked,
}: {
  view: NewsFeedView;
  savedCount: number;
  unreadInListCount: number;
  partialCount: number;
  hasItems: boolean;
  isMarkingRead: boolean;
  isReingestingBlocked: boolean;
  selectionMode?: boolean;
  onToggleSelectionMode?: () => void;
  onOpenProcess: () => void;
  onMarkAllRead: () => void;
  onReingestBlocked: () => void;
}) {
  const canSelect = hasItems;

  if (view === "saved" && savedCount > 0) {
    return (
      <NewsSavedContextStrip
        savedCount={savedCount}
        canSelect={canSelect}
        selectionMode={selectionMode}
        onToggleSelectionMode={onToggleSelectionMode}
        onOpenProcess={onOpenProcess}
      />
    );
  }
  if ((view === "inbox" || view === "unread") && hasItems && unreadInListCount > 0) {
    return (
      <NewsUnreadContextStrip
        unreadInListCount={unreadInListCount}
        canSelect={canSelect}
        selectionMode={selectionMode}
        isMarkingRead={isMarkingRead}
        onToggleSelectionMode={onToggleSelectionMode}
        onMarkAllRead={onMarkAllRead}
      />
    );
  }
  if (view === "queue" && partialCount > 0) {
    return (
      <div className="mx-auto hidden w-full max-w-3xl shrink-0 items-center justify-between gap-2 px-4 pt-3.5 pb-1 text-xs sm:px-6 lg:flex xl:max-w-none xl:px-3.5">
        <span className="text-muted-foreground">Thử lại tin bị chặn IP khi proxy sẵn sàng</span>
        <div className="flex shrink-0 items-center gap-1">
          {canSelect && (
            <SelectionModeToggleButton
              selectionMode={selectionMode}
              onToggle={onToggleSelectionMode}
            />
          )}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isReingestingBlocked}
            onClick={onReingestBlocked}
            className="h-7 gap-1 px-2.5 text-xs font-medium cursor-pointer"
          >
            {isReingestingBlocked ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-3.5" aria-hidden="true" />
            )}
            <span>Thử lại tin chặn IP</span>
          </Button>
        </div>
      </div>
    );
  }
  if (view === "savedArchived" && hasItems) {
    return (
      <div className="mx-auto hidden w-full max-w-3xl shrink-0 px-4 pt-3.5 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:px-6 lg:block xl:max-w-none xl:px-3.5">
        <div className="flex items-center justify-between gap-2">
          <span>Lưu trữ · Giữ ý cốt lõi &amp; liên kết Lesson</span>
          <SelectionModeToggleButton
            selectionMode={selectionMode}
            onToggle={onToggleSelectionMode}
          />
        </div>
      </div>
    );
  }
  if (canSelect && onToggleSelectionMode) {
    return (
      <div className="mx-auto hidden w-full max-w-3xl shrink-0 items-center justify-end px-4 pt-3.5 pb-1 sm:px-6 lg:flex xl:max-w-none xl:px-3.5">
        <SelectionModeToggleButton
          selectionMode={selectionMode}
          onToggle={onToggleSelectionMode}
        />
      </div>
    );
  }
  return null;
}

function NewsTopicQuickStrip({
  options,
  activeSlug,
  onSelect,
}: {
  options: SourceTopicFilterOption[];
  activeSlug: string;
  onSelect: (slug: string) => void;
}) {
  if (options.length === 0) return null;
  return (
    <div
      role="group"
      aria-label="Lọc nhanh theo Topic nguồn"
      className="mx-auto hidden w-full max-w-3xl shrink-0 items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-border/60 px-4 py-2 sm:px-6 lg:flex xl:max-w-none xl:px-3.5"
    >
      <Button
        type="button"
        size="xs"
        variant={!activeSlug ? "default" : "outline"}
        aria-pressed={!activeSlug}
        onClick={() => onSelect("")}
        className="h-7 shrink-0 rounded-full px-2.5 text-xs cursor-pointer"
      >
        Tất cả
      </Button>
      {options.map((opt) => {
        const isSelected = activeSlug === opt.slug;
        return (
          <Button
            key={opt.slug}
            type="button"
            size="xs"
            variant={isSelected ? "default" : "outline"}
            aria-pressed={isSelected}
            onClick={() => onSelect(opt.slug)}
            className="h-7 shrink-0 gap-1 rounded-full px-2.5 text-xs cursor-pointer"
          >
            <span className="max-w-36 truncate">{opt.title}</span>
            {typeof opt.itemCount === "number" && (
              <span className="tabular-nums opacity-75">{opt.itemCount}</span>
            )}
          </Button>
        );
      })}
    </div>
  );
}

function NewsActiveFilterStrip({
  chips,
  leftBorderClass,
}: {
  chips: { key: string; label: string; onClear: () => void }[];
  leftBorderClass: string;
}) {
  if (chips.length === 0) return null;
  return (
    <div
      aria-label="Bộ lọc đang bật"
      className={cn(
        "mx-auto mt-2.5 flex w-full max-w-3xl shrink-0 flex-wrap items-center gap-1.5 border-l-4 px-4 py-1 sm:px-6 xl:max-w-none xl:px-3.5",
        leftBorderClass
      )}
    >
      {chips.map((chip) => (
        <Button
          key={chip.key}
          type="button"
          variant="outline"
          size="xs"
          onClick={chip.onClear}
          aria-label={`Bỏ lọc ${chip.label}`}
          className="h-6 gap-1 rounded-full bg-card px-2 text-xs font-medium text-foreground shadow-2xs hover:bg-muted cursor-pointer"
        >
          <span>{chip.label}</span>
          <X className="size-3 text-muted-foreground" aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
}

function NewsFeedCardsSection({
  view,
  items,
  hasMore,
  isPanelVisible,
  selectedItemId,
  freshCardIds = EMPTY_ID_SET,
  readyCardIds = EMPTY_ID_SET,
  selectionMode = false,
  checkedIds = EMPTY_ID_SET,
  topicBadgeBySourceId,
  detectedTech = [],
  isLoadingMore,
  onSelectItem,
  onToggleSelect,
  onQuickSave,
  onQuickDismiss,
  onDismissRelated,
  onOpenExternal,
  onLoadMore,
}: {
  view: NewsFeedView;
  items: NewsItemDto[];
  hasMore: boolean;
  isPanelVisible: boolean;
  selectedItemId: string | undefined;
  freshCardIds?: Set<string>;
  readyCardIds?: Set<string>;
  selectionMode?: boolean;
  checkedIds?: Set<string>;
  topicBadgeBySourceId?: ReadonlyMap<string, NewsCardTopicBadge>;
  detectedTech?: readonly string[];
  isLoadingMore: boolean;
  onSelectItem: (item: NewsItemDto) => void;
  onToggleSelect?: (itemId: string) => void;
  onQuickSave?: (item: NewsItemDto) => void;
  onQuickDismiss?: (item: NewsItemDto) => void;
  onDismissRelated?: (relatedItems: NewsItemDto[]) => void;
  onOpenExternal: (item: NewsItemDto) => void;
  onLoadMore: () => void;
}) {
  const storyClusters = useMemo(() => groupNewsItemsByStory(items), [items]);
  const useClusterCards = view !== "savedArchived" && !selectionMode;

  let cardListContent: React.ReactNode;
  if (view === "savedArchived" && !selectionMode) {
    const similar = new Map<string, NewsItemDto[]>();
    for (const cluster of storyClusters) {
      if (!cluster.related.length) continue;
      const members = [cluster.primary, ...cluster.related];
      for (const member of members)
        similar.set(
          member.id,
          members.filter((it) => it.id !== member.id),
        );
    }
    cardListContent = items.map((item) => (
      <NewsCompactCard
        related={similar.get(item.id)}
        key={item.id}
        item={item}
        isSelected={isPanelVisible && selectedItemId === item.id}
        onSelect={onSelectItem}
        onRestore={onQuickSave}
        onOpenExternal={onOpenExternal}
      />
    ));
  } else if (useClusterCards) {
    cardListContent = storyClusters.map((cluster) => (
      <NewsStoryClusterItem
        key={cluster.id}
        cluster={cluster}
        isPanelVisible={isPanelVisible}
        selectedItemId={selectedItemId}
        freshCardIds={freshCardIds}
        readyCardIds={readyCardIds}
        selectionMode={selectionMode}
        checkedIds={checkedIds}
        topicBadgeBySourceId={topicBadgeBySourceId}
        detectedTech={detectedTech}
        onToggleSelect={onToggleSelect}
        onQuickSave={onQuickSave}
        onQuickDismiss={onQuickDismiss}
        onSelect={onSelectItem}
        onDismissRelated={onDismissRelated}
      />
    ));
  } else {
    cardListContent = items.map((item) => (
      <NewsCard
        key={item.id}
        item={item}
        isSelected={isPanelVisible && selectedItemId === item.id}
        isFresh={freshCardIds.has(item.id)}
        justReady={readyCardIds.has(item.id)}
        selectionMode={selectionMode}
        isChecked={checkedIds.has(item.id)}
        topicBadge={item.sourceId ? topicBadgeBySourceId?.get(item.sourceId) : undefined}
        matchedTech={matchNewsItemToOwnerTech(item, detectedTech)}
        onToggleSelect={onToggleSelect}
        onQuickSave={onQuickSave}
        onQuickDismiss={onQuickDismiss}
        onSelect={onSelectItem}
      />
    ));
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-2 px-3 py-2.5 sm:px-6 xl:max-w-none xl:px-3.5">
      {cardListContent}
      {hasMore && (
        <div className="flex justify-center pt-2 pb-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoadingMore}
            onClick={onLoadMore}
            className="h-9 gap-1.5 rounded-full px-4 text-xs cursor-pointer"
          >
            {isLoadingMore && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            <span>Tải thêm</span>
          </Button>
        </div>
      )}
    </div>
  );
}

function NewsFeedMainState({
  view,
  loadError,
  isLoading,
  isSwitchingView,
  showSwitchSkeleton,
  isLoadingMore,
  displayData,
  emptyMessage,
  hasClearableFilters,
  isPanelVisible,
  selectedItemId,
  freshCardIds,
  readyCardIds,
  selectionMode,
  checkedIds,
  topicBadgeBySourceId,
  detectedTech = [],
  onRetry,
  onResetFilters,
  onOpenPaste,
  onSelectItem,
  onToggleSelect,
  onQuickSave,
  onQuickDismiss,
  onDismissRelated,
  onOpenExternal,
  onLoadMore,
}: {
  view: NewsFeedView;
  loadError: string | null;
  isLoading: boolean;
  isSwitchingView: boolean;
  showSwitchSkeleton: boolean;
  isLoadingMore: boolean;
  displayData: NewsFeedResponseDto;
  emptyMessage: { title: string; hint: string };
  hasClearableFilters: boolean;
  isPanelVisible: boolean;
  selectedItemId: string | undefined;
  freshCardIds: Set<string>;
  readyCardIds: Set<string>;
  selectionMode: boolean;
  checkedIds: Set<string>;
  topicBadgeBySourceId?: ReadonlyMap<string, NewsCardTopicBadge>;
  detectedTech?: readonly string[];
  onRetry: () => void;
  onResetFilters: () => void;
  onOpenPaste: () => void;
  onSelectItem: (item: NewsItemDto) => void;
  onToggleSelect: (itemId: string) => void;
  onQuickSave?: (item: NewsItemDto) => void;
  onQuickDismiss?: (item: NewsItemDto) => void;
  onDismissRelated?: (relatedItems: NewsItemDto[]) => void;
  onOpenExternal: (item: NewsItemDto) => void;
  onLoadMore: () => void;
}) {
  if (loadError) {
    return (
      <div
        className="mx-4 mt-3 flex items-start gap-3 rounded-lg border border-border bg-card p-4 sm:mx-5 motion-safe:animate-in motion-safe:fade-in duration-150"
        role="alert"
      >
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">Không tải được danh sách tin</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{loadError}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="h-8 shrink-0 gap-1.5 px-2.5 text-xs cursor-pointer"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span>Thử lại</span>
        </Button>
      </div>
    );
  }

  if (isLoading || showSwitchSkeleton) {
    return <NewsFeedListSkeleton />;
  }

  const isDimmed = isSwitchingView && !isLoadingMore;

  if (displayData.items.length === 0) {
    return (
      <div
        className={cn(
          "flex flex-1 flex-col items-center justify-center px-4 py-8 text-center transition-opacity duration-150 sm:px-6 motion-safe:animate-in motion-safe:fade-in",
          isDimmed && "pointer-events-none opacity-60"
        )}
      >
        <div className="mb-3.5 flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Inbox className="size-5" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-foreground">{emptyMessage.title}</h2>
        <p className="mt-1.5 max-w-sm text-sm text-balance text-muted-foreground">
          {emptyMessage.hint}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {hasClearableFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onResetFilters}
              className="h-9 gap-1.5 px-3 text-sm cursor-pointer"
            >
              <X className="size-4" aria-hidden="true" />
              <span>Xoá bộ lọc</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            onClick={onOpenPaste}
            className="h-9 gap-1.5 px-3 text-sm cursor-pointer"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Thêm link</span>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "news-content-reveal transition-opacity duration-150",
        isDimmed && "pointer-events-none opacity-60"
      )}
    >
      <NewsFeedCardsSection
        view={view}
        items={displayData.items}
        hasMore={Boolean(displayData.hasMore)}
        isPanelVisible={isPanelVisible}
        selectedItemId={selectedItemId}
        freshCardIds={freshCardIds}
        readyCardIds={readyCardIds}
        selectionMode={selectionMode}
        checkedIds={checkedIds}
        topicBadgeBySourceId={topicBadgeBySourceId}
        detectedTech={detectedTech}
        isLoadingMore={isLoadingMore}
        onSelectItem={onSelectItem}
        onToggleSelect={onToggleSelect}
        onQuickSave={onQuickSave}
        onQuickDismiss={onQuickDismiss}
        onDismissRelated={view === "inbox" ? onDismissRelated : undefined}
        onOpenExternal={onOpenExternal}
        onLoadMore={onLoadMore}
      />
    </div>
  );
}

function NewsReaderSlot({
  isWide,
  isSwitchingView,
  showSwitchSkeleton,
  selectedItem,
  hasItems,
  hasLoadError,
  isLoading,
  renderReaderPanel,
}: {
  isWide: boolean;
  isSwitchingView: boolean;
  showSwitchSkeleton: boolean;
  selectedItem: NewsItemDto | null;
  hasItems: boolean;
  hasLoadError: boolean;
  isLoading: boolean;
  renderReaderPanel: (item: NewsItemDto) => React.ReactNode;
}) {
  if (isWide && selectedItem && (!isSwitchingView || !showSwitchSkeleton)) {
    return (
      <div
        className={cn(
          "hidden min-h-0 min-w-0 flex-1 flex-col transition-opacity duration-150 xl:flex",
          isSwitchingView && "pointer-events-none opacity-60"
        )}
      >
        {renderReaderPanel(selectedItem)}
      </div>
    );
  }
  const isSettling =
    showSwitchSkeleton ||
    (!hasLoadError && isLoading) ||
    (!isSwitchingView && hasItems && !selectedItem);
  if (isSettling) {
    return <NewsReaderSkeleton />;
  }
  return <div className="hidden flex-1 bg-card xl:block" />;
}

/** Items and opening step for ProcessNewsSheet; the long-press shortcut opens step 2 with that one item selected. */
function buildProcessSheetInput(
  items: NewsItemDto[],
  shortcutItem: NewsItemDto | null,
  archiveBatch: NewsItemDto[],
): {
  items: NewsItemDto[];
  initialItemIds?: string[];
  initialStep?: "shortlist" | "synthesize";
} {
  if (archiveBatch.length)
    return {
      items: archiveBatch,
      initialItemIds: archiveBatch.map((it) => it.id),
      initialStep: "synthesize",
    };
  if (!shortcutItem) return { items };
  const isListed = items.some((it) => it.id === shortcutItem.id);
  return {
    items: isListed ? items : [shortcutItem, ...items],
    initialItemIds: [shortcutItem.id],
    initialStep: "synthesize",
  };
}

function resolveListScrollClass(
  isFeedEmpty: boolean,
  isLoading: boolean,
  showSwitchSkeleton: boolean
): string {
  const isShowingLoader = isLoading || showSwitchSkeleton;
  return cn(
    "min-h-0 flex-1 overflow-y-auto overscroll-contain",
    !isShowingLoader && "news-feed-scroll-area",
    (isFeedEmpty || isShowingLoader) && "flex flex-col"
  );
}

/** Undo ids to offer in a toast; null when the action is silent or cannot be undone. */
function getShownUndoIds(
  result: { undoIds?: string[] } | null | undefined,
  isSilent: boolean
): string[] | null {
  return !isSilent && result?.undoIds?.length ? result.undoIds : null;
}

export function NewsFeedClient({
  initialData,
  initialParams,
  initialItemId,
  initialSources = [],
  initialTopics = [],
  initialDetectedTech = [],
  initialSourcesOpen = false,
  initialWorkerHealth,
  workerConfigured = false,
}: NewsFeedClientProps) {
  const { toast } = useToast();

  const [view, setView] = useQueryState(
    "view",
    parseAsStringLiteral(VIEW_VALUES).withDefault(initialParams.view)
  );
  const [origin, setOrigin] = useQueryState(
    "origin",
    parseAsString.withDefault(initialParams.origin ?? "")
  );
  const [tag, setTag] = useQueryState(
    "tag",
    parseAsString.withDefault(initialParams.tag ?? "")
  );
  const [contentType, setContentType] = useQueryState(
    "contentType",
    parseAsString.withDefault(initialParams.contentType ?? "")
  );
  const [signalLevel, setSignalLevel] = useQueryState(
    "signal",
    parseAsString.withDefault(initialParams.signalLevel ?? "")
  );
  const [readState, setReadState] = useQueryState(
    "readState",
    parseAsString.withDefault(initialParams.readState ?? "")
  );
  const [sourceId, setSourceId] = useQueryState(
    "sourceId",
    parseAsString.withDefault(initialParams.sourceId ?? "")
  );
  const [topicSlug, setTopicSlug] = useQueryState(
    "topic",
    parseAsString.withDefault(initialParams.topicSlug ?? "")
  );
  const [ingestStatus, setIngestStatus] = useQueryState(
    "ingestStatus",
    parseAsString.withDefault(initialParams.ingestStatus ?? "")
  );
  const [q, setQ] = useQueryState(
    "q",
    parseAsString
      .withDefault(initialParams.q ?? "")
      .withOptions({ shallow: true, limitUrlUpdates: debounce(250) })
  );
  const [sort, setSort] = useQueryState(
    "sort",
    parseAsStringLiteral(SORT_VALUES).withDefault(initialParams.sort)
  );
  const [itemParam] = useQueryState(
    "item",
    parseAsString.withDefault(initialItemId ?? "")
  );

  const [shelfFilter, setShelfFilter] = useShelfFilter();
  const [archiveBatch, setArchiveBatch] = useState<NewsItemDto[]>([]);
  const [limit, setLimit] = useState(DEFAULT_PAGE_LIMIT);
  const initialFilterKey = serializeParams({ ...initialParams, limit: DEFAULT_PAGE_LIMIT });
  const [data, setData] = useState<NewsFeedResponseDto>(initialData);
  // Filter key the current `data` belongs to; differs from `filterKey` while a tab switch loads
  const [dataKey, setDataKey] = useState<string>(initialFilterKey);
  // Client-side stale-while-revalidate cache so revisiting a tab/filter renders instantaneously
  const [feedCache, setFeedCache] = useState<Record<string, NewsFeedResponseDto>>(() => ({
    [initialFilterKey]: initialData,
  }));
  const cacheVersionRef = useRef(0);
  const [sources, setSources] = useState<NewsSourceDto[]>(initialSources);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isPasteOpen, setIsPasteOpen] = useState(false);
  const [isSourcesOpen, setIsSourcesOpen] = useState(initialSourcesOpen);
  const [isProcessOpen, setIsProcessOpen] = useState(false);
  // Set when Process News is opened from the reader's long-press menu for one item
  const [processShortcutItem, setProcessShortcutItem] = useState<NewsItemDto | null>(null);
  const [prevItemParam, setPrevItemParam] = useState(itemParam);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(() => initialItemId ?? null);
  const [didSwitchSelection, setDidSwitchSelection] = useState(false);
  const [pinnedReaderItem, setPinnedReaderItem] = useState<NewsItemDto | null>(null);
  const [isPanelOpenOnNarrow, setIsPanelOpenOnNarrow] = useState<boolean>(() =>
    Boolean(initialItemId)
  );
  if (itemParam !== prevItemParam) {
    setPrevItemParam(itemParam);
    if (itemParam) {
      setSelectedItemId(itemParam);
      setDidSwitchSelection(true);
      setPinnedReaderItem(null);
      setIsPanelOpenOnNarrow(true);
    }
  }
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(EMPTY_ID_SET);
  const [isBulkBusy, setIsBulkBusy] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [saveAction, setSaveAction] = useState<{
    id: string;
    targetSaved: boolean;
    phase: NewsSaveStage;
  } | null>(null);
  const saveActionIdRef = useRef<string | null>(null);
  const [dismissAction, setDismissAction] = useState<{
    id: string;
    phase: NewsDismissStage;
  } | null>(null);
  const dismissActionIdRef = useRef<string | null>(null);
  const [enteredItem, setEnteredItem] = useState<{
    id: string;
    mode: "save" | "dismiss";
  } | null>(null);
  const [freshCardIds, setFreshCardIds] = useState<Set<string>>(EMPTY_ID_SET);
  const [readyCardIds, setReadyCardIds] = useState<Set<string>>(EMPTY_ID_SET);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [isMarkingRead, setIsMarkingRead] = useState(false);
  const [isReingestingBlocked, setIsReingestingBlocked] = useState(false);
  const [workerHealth, setWorkerHealth] = useState<NewsWorkerHealthDto | null>(() =>
    initialWorkerHealth ??
    (workerConfigured ? null : { configured: false, status: "unconfigured" })
  );
  const [isCheckingWorker, setIsCheckingWorker] = useState(false);

  useEffect(() => {
    if (!workerConfigured || initialWorkerHealth) return;
    let cancelled = false;
    void newsService
      .fetchNewsWorkerHealth()
      .then((health) => {
        if (!cancelled) setWorkerHealth(health);
      })
      .catch(() => {
        if (!cancelled) setWorkerHealth({ configured: true, status: "offline" });
      });
    return () => {
      cancelled = true;
    };
  }, [initialWorkerHealth, workerConfigured]);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const listScrollTopRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const handleCloseFilter = useCallback(() => setIsFilterOpen(false), []);
  const pendingScrollItemIdRef = useRef<string | null>(null);

  const validContentType = useMemo<NewsContentTypeTag | undefined>(() => {
    return NEWS_CONTENT_TYPE_TAGS.some((item) => item.tag === contentType)
      ? (contentType as NewsContentTypeTag)
      : undefined;
  }, [contentType]);

  const validSignalLevel = parseValidSignalLevel(signalLevel);
  const validReadState = parseValidReadState(readState);
  const validIngestStatus = parseValidIngestStatus(ingestStatus);

  const currentQueryParams = useMemo<NewsFeedQueryParams>(
    () => ({
      view,
      ...shelfFilter,
      origin: parseValidOrigin(origin),
      tag: tag.trim().toLowerCase() || undefined,
      contentType: validContentType,
      signalLevel: validSignalLevel,
      readState: validReadState,
      sourceId: normalizeOptionalFilter(sourceId),
      topicSlug: normalizeOptionalFilter(topicSlug.toLowerCase()),
      ingestStatus: validIngestStatus,
      q: normalizeOptionalFilter(q),
      sort,
      limit,
    }),
    [
      view,
      shelfFilter,
      origin,
      tag,
      validContentType,
      validSignalLevel,
      validReadState,
      sourceId,
      topicSlug,
      validIngestStatus,
      q,
      sort,
      limit,
    ],
  );

  const filterKey = serializeParams(currentQueryParams);
  const cachedForKey = feedCache[filterKey];
  const displayData = dataKey === filterKey ? data : (cachedForKey ?? data);
  const isSwitchingView = dataKey !== filterKey && !cachedForKey;
  const showSwitchSkeleton = useDelayedFlag(
    isSwitchingView && !isLoadingMore && !loadError,
    SWITCH_SKELETON_DELAY_MS
  );

  const invalidateFeedCache = useCallback(() => {
    cacheVersionRef.current += 1;
    setFeedCache({});
  }, []);

  // Polling, post-update refreshes and tab switches all fetch with the filters they started with.
  // A slow response for an old tab must never overwrite the list of the tab now on screen.
  const latestFilterKeyRef = useRef(filterKey);
  const latestDataKeyRef = useRef(dataKey);
  const latestSelectedIdRef = useRef<string | null>(selectedItemId);
  const latestDisplayItemsRef = useRef<NewsItemDto[]>(displayData.items);
  useEffect(() => {
    latestFilterKeyRef.current = filterKey;
    latestDataKeyRef.current = dataKey;
    latestSelectedIdRef.current = selectedItemId;
    latestDisplayItemsRef.current = displayData.items;
  });

  useEffect(() => {
    if (freshCardIds.size === 0 && readyCardIds.size === 0) return;
    const clearDelay = prefersReducedMotion() ? 0 : ARRIVAL_HIGHLIGHT_MS;
    const timer = window.setTimeout(() => {
      setFreshCardIds(EMPTY_ID_SET);
      setReadyCardIds(EMPTY_ID_SET);
    }, clearDelay);
    return () => window.clearTimeout(timer);
  }, [freshCardIds, readyCardIds]);

  const loadFeed = useCallback(async (params: NewsFeedQueryParams): Promise<void> => {
    const key = serializeParams(params);
    const version = cacheVersionRef.current;
    const next = await newsService.fetchNewsFeed(params);
    if (version === cacheVersionRef.current) {
      setFeedCache((prev) => ({ ...prev, [key]: next }));
    }
    if (key !== latestFilterKeyRef.current) return;
    if (key === latestDataKeyRef.current && latestDisplayItemsRef.current.length > 0) {
      const { freshIds, readyIds } = detectFeedArrivals(
        latestDisplayItemsRef.current,
        next.items
      );
      if (freshIds.length > 0) setFreshCardIds(new Set(freshIds));
      if (readyIds.length > 0) setReadyCardIds(new Set(readyIds));
    }
    setData(next);
    setDataKey(key);
    setLoadError(null);
  }, []);

  const refreshFeed = useCallback(
    async (options: { showLoading?: boolean; invalidateCache?: boolean } = {}) => {
      if (options.invalidateCache) invalidateFeedCache();
      if (options.showLoading) setIsLoading(true);
      try {
        await loadFeed(currentQueryParams);
      } catch (error) {
        setLoadError(
          error instanceof Error ? error.message : "Không thể tải danh sách tin."
        );
      } finally {
        if (options.showLoading) setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [currentQueryParams, invalidateFeedCache, loadFeed]
  );

  // Fetch when URL filter parameters or page limit diverge from the data on screen
  const hasCachedForKey = Boolean(cachedForKey);
  useEffect(() => {
    if (filterKey === dataKey) return;
    loadFeed(currentQueryParams)
      .catch((error: unknown) => {
        if (serializeParams(currentQueryParams) !== latestFilterKeyRef.current || hasCachedForKey) {
          return;
        }
        setLoadError(
          error instanceof Error ? error.message : "Không thể tải danh sách tin."
        );
      })
      .finally(() => {
        setIsLoadingMore(false);
      });
  }, [currentQueryParams, dataKey, filterKey, hasCachedForKey, loadFeed]);

  const activeJobsCount = displayData.counts.queued + displayData.counts.processing;
  useEffect(() => {
    if (activeJobsCount === 0) return;
    const timer = window.setInterval(() => {
      loadFeed(currentQueryParams).catch(() => {
        // Keep UI stable on transient polling failure
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [activeJobsCount, currentQueryParams, loadFeed]);

  const isWide = useIsWide();

  const selectedItem = useMemo<NewsItemDto | null>(() => {
    const picked = displayData.items.find((item) => item.id === selectedItemId);
    if (picked) return picked;
    if (pinnedReaderItem && pinnedReaderItem.id === selectedItemId) return pinnedReaderItem;
    // Wide screens always show a reader, so fall back to the first item in the list
    return isWide ? (displayData.items[0] ?? null) : null;
  }, [displayData.items, isWide, pinnedReaderItem, selectedItemId]);

  const latestResolvedSelectedIdRef = useRef<string | null>(selectedItem?.id ?? null);
  useEffect(() => {
    latestResolvedSelectedIdRef.current = selectedItem?.id ?? null;
  });

  const isNarrowDrawerOpen =
    !isWide && !isSwitchingView && Boolean(selectedItem) && isPanelOpenOnNarrow;
  const isPanelVisible =
    isNarrowDrawerOpen || (isWide && !isSwitchingView && Boolean(selectedItem));

  useLayoutEffect(() => {
    if (isWide || isPanelVisible) return;
    const el = listScrollRef.current;
    if (el && listScrollTopRef.current > 0 && el.scrollTop !== listScrollTopRef.current) {
      el.scrollTop = listScrollTopRef.current;
    }
  }, [isPanelVisible, isWide]);

  useEffect(() => {
    const targetId = pendingScrollItemIdRef.current;
    if (!targetId || selectedItem?.id !== targetId) return;
    pendingScrollItemIdRef.current = null;
    const cardEl = listScrollRef.current?.querySelector<HTMLElement>(
      `[data-news-card-id="${targetId}"]`
    );
    cardEl?.scrollIntoView?.({
      block: "nearest",
      behavior: isWide ? resolveScrollBehavior() : "auto",
    });
  }, [isWide, selectedItem?.id]);

  const isLoadingMoreRef = useRef(false);
  const handleLoadMoreRef = useRef<() => Promise<void>>(async () => {});
  const maybePrefetchNextPage = useCallback(
    (targetIdx: number) => {
      if (!displayData.hasMore || isLoadingMore || isLoading || isLoadingMoreRef.current) return;
      if (targetIdx >= 0 && displayData.items.length - 1 - targetIdx <= AUTO_LOAD_MORE_THRESHOLD) {
        void handleLoadMoreRef.current();
      }
    },
    [displayData.hasMore, displayData.items.length, isLoading, isLoadingMore]
  );

  const selectByOffset = useCallback(
    (offset: 1 | -1) => {
      if (displayData.items.length === 0) return;
      const index = selectedItem
        ? displayData.items.findIndex((item) => item.id === selectedItem.id)
        : -1;
      const nextIndex = Math.min(Math.max(index + offset, 0), displayData.items.length - 1);
      const nextId = displayData.items[nextIndex].id;
      pendingScrollItemIdRef.current = nextId;
      setDidSwitchSelection(true);
      setSelectedItemId(nextId);
      if (isWide && selectedItem?.id !== nextId) {
        setEnteredItem({ id: nextId, mode: "save" });
      }
      maybePrefetchNextPage(nextIndex);
    },
    [displayData.items, isWide, maybePrefetchNextPage, selectedItem]
  );

  const refreshLifecycle = useCallback(() => {
    setPinnedReaderItem(null);
    void refreshFeed({ invalidateCache: true });
  }, [refreshFeed]);
  const { notify, report, move } = useNewsLifecycle(refreshLifecycle);
  const applyItemUpdate = useCallback(
    async (
      id: string,
      patch: Parameters<typeof newsService.updateNewsItem>[1],
      successMessage?: string,
      { isBackground = false }: { isBackground?: boolean } = {},
    ): Promise<boolean> => {
      // Background updates (auto-read) must not lock the decision buttons
      if (!isBackground) setBusyItemId(id);
      setPinnedReaderItem((current) =>
        current?.id === id ? ({ ...current, ...patch } as NewsItemDto) : current,
      );
      try {
        const result = await newsService.updateNewsItem(id, patch);
        await refreshFeed({ invalidateCache: true });
        if (successMessage) notify(successMessage, result?.undoIds);
        return true;
      } catch (error) {
        toast(error instanceof Error ? error.message : "Không thể cập nhật bài tin.", "error");
        return false;
      } finally {
        if (!isBackground) setBusyItemId(null);
      }
    },
    [refreshFeed, toast, notify],
  );

  useEffect(() => {
    if (!enteredItem) return;
    const clearDelay = prefersReducedMotion() ? 0 : SAVE_ENTER_CLEAR_MS;
    const timer = window.setTimeout(() => {
      setEnteredItem((current) => (current === enteredItem ? null : current));
    }, clearDelay);
    return () => window.clearTimeout(timer);
  }, [enteredItem]);
  const saveAdvanceSeqRef = useRef(0);
  const dismissAdvanceSeqRef = useRef(0);
  const cancelPendingSaveAdvance = useCallback(() => {
    saveAdvanceSeqRef.current += 1;
    saveActionIdRef.current = null;
    setSaveAction(null);
    dismissAdvanceSeqRef.current += 1;
    dismissActionIdRef.current = null;
    setDismissAction(null);
    setEnteredItem(null);
  }, []);
  useEffect(() => cancelPendingSaveAdvance, [cancelPendingSaveAdvance]);

  const handleCloseNarrowDrawer = useCallback(() => {
    cancelPendingSaveAdvance();
    setIsPanelOpenOnNarrow(false);
    setPinnedReaderItem(null);
  }, [cancelPendingSaveAdvance]);

  const handleSelectItem = useCallback(
    (item: NewsItemDto) => {
      cancelPendingSaveAdvance();
      if (listScrollRef.current) {
        listScrollTopRef.current = listScrollRef.current.scrollTop;
      }
      setDidSwitchSelection(true);
      setSelectedItemId(item.id);
      if (isWide && latestResolvedSelectedIdRef.current !== item.id) {
        setEnteredItem({ id: item.id, mode: "save" });
      }
      setPinnedReaderItem(null);
      setIsPanelOpenOnNarrow(true);
      const targetIdx = displayData.items.findIndex((row) => row.id === item.id);
      maybePrefetchNextPage(targetIdx);
    },
    [cancelPendingSaveAdvance, displayData.items, isWide, maybePrefetchNextPage]
  );

  const patchReadStateInCache = useCallback(
    (item: NewsItemDto, nextState: ReadState, unreadDelta: number) => {
      setPinnedReaderItem((current) =>
        current?.id === item.id ? { ...current, readState: nextState } : current
      );
      setData((prev) =>
        patchFeedReadState(prev, latestDataKeyRef.current, item.id, nextState, unreadDelta)
      );
      setFeedCache((prev) => {
        const nextCache: Record<string, NewsFeedResponseDto> = {};
        for (const [key, cached] of Object.entries(prev)) {
          nextCache[key] = patchFeedReadState(cached, key, item.id, nextState, unreadDelta);
        }
        return nextCache;
      });
    },
    []
  );

  const applyReadStateUpdate = useCallback(
    async (item: NewsItemDto, nextState: ReadState) => {
      if (nextState === item.readState) return;
      const prevReadState = item.readState;
      let unreadDelta = 0;
      if (item.reviewStatus === "published") {
        unreadDelta = nextState === "unread" ? 1 : -1;
      }

      patchReadStateInCache(item, nextState, unreadDelta);
      try {
        await newsService.updateNewsItem(item.id, { readState: nextState });
        if (view === "unread") {
          await refreshFeed({ invalidateCache: true });
        }
      } catch (error) {
        patchReadStateInCache(item, prevReadState, -unreadDelta);
        toast(
          error instanceof Error ? error.message : "Không thể cập nhật bài tin.",
          "error"
        );
      }
    },
    [patchReadStateInCache, refreshFeed, toast, view]
  );

  const handleToggleRead = useCallback(
    (item: NewsItemDto, nextState: "read" | "unread") => {
      void applyReadStateUpdate(item, nextState);
    },
    [applyReadStateUpdate]
  );

  const optimisticallyPatchFeed = useCallback(
    (item: NewsItemDto, patch: NewsItemPatch) => {
      if (dataKey === filterKey) {
        setData((prev) => applyOptimisticFeedPatch(prev, view, item.id, patch, item));
        setFeedCache({});
        return;
      }
      setFeedCache((prev) => {
        const cached = prev[filterKey];
        return cached
          ? { [filterKey]: applyOptimisticFeedPatch(cached, view, item.id, patch, item) }
          : {};
      });
    },
    [dataKey, filterKey, view]
  );

  const restoreFeedSnapshot = useCallback(
    (snapshot: NewsFeedResponseDto, snapshotKey: string) => {
      if (latestFilterKeyRef.current !== snapshotKey) return;
      if (dataKey === snapshotKey) {
        setData(snapshot);
        return;
      }
      setFeedCache((prev) => ({ ...prev, [snapshotKey]: snapshot }));
    },
    [dataKey]
  );

  /** Apply an optimistic triage decision and advance immediately to the neighbouring item. */
  const decide = useCallback(
    async (
      item: NewsItemDto,
      patch: NewsItemPatch,
      successMessage: string
    ) => {
      cancelPendingSaveAdvance();
      const neighbour =
        findNeighbourItem(displayData.items, item.id) ??
        (pinnedReaderItem?.id === item.id ? (displayData.items[0] ?? null) : null);
      const wasSelected = selectedItem?.id === item.id;
      const nextSelectedId = neighbour?.id ?? null;
      const snapshot = displayData;
      const snapshotKey = filterKey;
      const prevPinned = pinnedReaderItem;

      optimisticallyPatchFeed(item, patch);
      if (wasSelected) {
        pendingScrollItemIdRef.current = nextSelectedId;
        latestSelectedIdRef.current = nextSelectedId;
        setPinnedReaderItem(null);
        setSelectedItemId(nextSelectedId);
        if (!neighbour) setIsPanelOpenOnNarrow(false);
      }

      const isDone = await applyItemUpdate(item.id, patch, successMessage, {
        isBackground: true,
      });
      if (isDone) return;

      restoreFeedSnapshot(snapshot, snapshotKey);
      if (wasSelected) {
        setPinnedReaderItem(prevPinned);
        setSelectedItemId((current) => (current === nextSelectedId ? item.id : current));
        setIsPanelOpenOnNarrow(true);
      }
    },
    [
      applyItemUpdate,
      cancelPendingSaveAdvance,
      displayData,
      filterKey,
      optimisticallyPatchFeed,
      pinnedReaderItem,
      restoreFeedSnapshot,
      selectedItem,
    ]
  );

  const commitNextReaderSelection = useCallback(
    (itemId: string, fallbackNeighbour: NewsItemDto | null, enterMode: "save" | "dismiss") => {
      const nextNeighbour = resolveNextReaderNeighbour(
        latestDisplayItemsRef.current,
        fallbackNeighbour,
        itemId
      );
      const nextSelectedId = nextNeighbour?.id ?? null;
      pendingScrollItemIdRef.current = nextSelectedId;
      latestSelectedIdRef.current = nextSelectedId;
      setDidSwitchSelection(true);
      setPinnedReaderItem(null);
      setSelectedItemId(nextSelectedId);
      setEnteredItem(nextSelectedId ? { id: nextSelectedId, mode: enterMode } : null);
      if (!nextNeighbour) setIsPanelOpenOnNarrow(false);
    },
    []
  );

  const finishSaveConfirmation = useCallback(
    async ({
      item,
      patch,
      seq,
      snapshotKey,
      wasSelected,
      targetSaved,
      advanceOnDone,
      fallbackNeighbour,
    }: {
      item: NewsItemDto;
      patch: NewsItemPatch;
      seq: number;
      snapshotKey: string;
      wasSelected: boolean;
      targetSaved: boolean;
      advanceOnDone: boolean;
      fallbackNeighbour: NewsItemDto | null;
    }) => {
      const stillViewingItem = () =>
        saveAdvanceSeqRef.current === seq &&
        latestFilterKeyRef.current === snapshotKey &&
        latestSelectedIdRef.current === item.id;

      const clearIfCurrent = () => {
        if (saveActionIdRef.current !== item.id) return;
        saveActionIdRef.current = null;
        setSaveAction(null);
      };

      if (!wasSelected || !stillViewingItem()) {
        clearIfCurrent();
        return;
      }

      setPinnedReaderItem({ ...item, ...patch });
      setSaveAction({ id: item.id, targetSaved, phase: "confirmed" });
      await waitForSaveStep(SAVE_CONFIRM_BEAT_MS);
      if (!stillViewingItem()) {
        clearIfCurrent();
        return;
      }

      if (!advanceOnDone) {
        clearIfCurrent();
        setPinnedReaderItem(null);
        return;
      }

      setSaveAction({ id: item.id, targetSaved, phase: "exiting" });
      await waitForSaveStep(SAVE_EXIT_MS);
      if (!stillViewingItem()) {
        clearIfCurrent();
        return;
      }

      clearIfCurrent();
      commitNextReaderSelection(item.id, fallbackNeighbour, "save");
    },
    [commitNextReaderSelection]
  );

  /** Persist Save/Unsave silently (error-only toast), show loading UI, then transition cleanly to next post. */
  const runSaveTransition = useCallback(
    async (
      item: NewsItemDto,
      patch: NewsItemPatch,
      {
        targetSaved,
        advanceOnDone,
        isSilent = false,
      }: { targetSaved: boolean; advanceOnDone: boolean; isSilent?: boolean },
    ) => {
      if (saveActionIdRef.current === item.id || dismissActionIdRef.current === item.id) return;

      saveAdvanceSeqRef.current += 1;
      const seq = saveAdvanceSeqRef.current;
      const fallbackNeighbour =
        findNeighbourItem(displayData.items, item.id) ??
        (pinnedReaderItem?.id === item.id ? (displayData.items[0] ?? null) : null);
      const wasSelected = selectedItem?.id === item.id;
      const snapshotKey = filterKey;
      const prevPinned = pinnedReaderItem;

      saveActionIdRef.current = item.id;
      setSaveAction({ id: item.id, targetSaved, phase: "saving" });
      setEnteredItem(null);

      if (wasSelected) {
        latestSelectedIdRef.current = item.id;
        setPinnedReaderItem(item);
        setSelectedItemId(item.id);
      }

      try {
        const result = await newsService.updateNewsItem(item.id, {
          ...patch,
          ...restoreOptions([item]),
        });
        const undoIds = getShownUndoIds(result, isSilent);
        if (undoIds) notify(targetSaved ? "Đã lưu tin" : "Đã bỏ lưu tin", undoIds);
      } catch (error) {
        if (saveAdvanceSeqRef.current === seq) {
          saveActionIdRef.current = null;
          setSaveAction(null);
          if (
            wasSelected &&
            latestFilterKeyRef.current === snapshotKey &&
            latestSelectedIdRef.current === item.id
          ) {
            setPinnedReaderItem(prevPinned);
          }
        }
        toast(error instanceof Error ? error.message : "Không thể cập nhật bài tin.", "error");
        return;
      }

      optimisticallyPatchFeed(item, patch);
      void refreshFeed({ invalidateCache: true });

      await finishSaveConfirmation({
        item,
        patch,
        seq,
        snapshotKey,
        wasSelected,
        targetSaved,
        advanceOnDone,
        fallbackNeighbour,
      });
    },
    [
      displayData.items,
      filterKey,
      finishSaveConfirmation,
      notify,
      optimisticallyPatchFeed,
      pinnedReaderItem,
      refreshFeed,
      selectedItem,
      toast,
    ],
  );

  /** Double-tap save: shows save burst, persists silently, then advances once confirmed. */
  const handleStaySave = useCallback(
    async (item: NewsItemDto, { isSilent = false }: { isSilent?: boolean } = {}) => {
      if (item.isSaved && item.reviewStatus !== "dismissed") return;
      const patch =
        item.reviewStatus === "dismissed"
          ? { isSaved: true, reviewStatus: "published" as const }
          : { isSaved: true };
      const advanceOnDone =
        view !== "all" && !itemMatchesView({ ...item, ...patch } as NewsItemDto, view);
      await runSaveTransition(item, patch, { targetSaved: true, advanceOnDone, isSilent });
    },
    [runSaveTransition, view]
  );

  const handleToggleSave = useCallback(
    (item: NewsItemDto) => {
      const { patch, nextSaved } = buildToggleSaveAction(item);
      const advanceOnDone =
        view !== "all" && !itemMatchesView({ ...item, ...patch } as NewsItemDto, view);
      void runSaveTransition(item, patch, { targetSaved: nextSaved, advanceOnDone });
    },
    [runSaveTransition, view]
  );

  const finishDismissTransition = useCallback(
    async ({
      item,
      seq,
      snapshotKey,
      wasSelected,
      fallbackNeighbour,
    }: {
      item: NewsItemDto;
      seq: number;
      snapshotKey: string;
      wasSelected: boolean;
      fallbackNeighbour: NewsItemDto | null;
    }) => {
      const stillViewingItem = () =>
        dismissAdvanceSeqRef.current === seq &&
        latestFilterKeyRef.current === snapshotKey &&
        latestSelectedIdRef.current === item.id;

      const clearIfCurrent = () => {
        if (dismissActionIdRef.current !== item.id) return;
        dismissActionIdRef.current = null;
        setDismissAction(null);
      };

      if (!wasSelected || !stillViewingItem()) {
        clearIfCurrent();
        return;
      }

      setDismissAction({ id: item.id, phase: "exiting" });
      await waitForSaveStep(DISMISS_EXIT_MS);
      if (!stillViewingItem()) {
        clearIfCurrent();
        return;
      }

      clearIfCurrent();
      commitNextReaderSelection(item.id, fallbackNeighbour, "dismiss");
    },
    [commitNextReaderSelection]
  );

  const handleDismiss = useCallback(
    async (item: NewsItemDto, { isSilent = false }: { isSilent?: boolean } = {}) => {
      if (dismissActionIdRef.current === item.id || saveActionIdRef.current === item.id) return;
      cancelPendingSaveAdvance();
      dismissAdvanceSeqRef.current += 1;
      const seq = dismissAdvanceSeqRef.current;
      const fallbackNeighbour =
        findNeighbourItem(displayData.items, item.id) ??
        (pinnedReaderItem?.id === item.id ? (displayData.items[0] ?? null) : null);
      const wasSelected = selectedItem?.id === item.id;
      const snapshotKey = filterKey;
      const prevPinned = pinnedReaderItem;

      dismissActionIdRef.current = item.id;
      setDismissAction({ id: item.id, phase: "dismissing" });
      setEnteredItem(null);

      if (wasSelected) {
        latestSelectedIdRef.current = item.id;
        setPinnedReaderItem(item);
        setSelectedItemId(item.id);
      }

      try {
        const result = await newsService.updateNewsItem(item.id, {
          reviewStatus: "dismissed",
          isSaved: false,
          ...versionOptions([item]),
        });
        const undoIds = getShownUndoIds(result, isSilent);
        if (undoIds) notify("Đã bỏ qua tin", undoIds);
      } catch (error) {
        if (dismissAdvanceSeqRef.current === seq) {
          dismissActionIdRef.current = null;
          setDismissAction(null);
          if (
            wasSelected &&
            latestFilterKeyRef.current === snapshotKey &&
            latestSelectedIdRef.current === item.id
          ) {
            setPinnedReaderItem(prevPinned);
          }
        }
        toast(error instanceof Error ? error.message : "Không thể bỏ qua bài tin.", "error");
        return;
      }

      // Update feed silently once confirmed; only failures show a toast
      optimisticallyPatchFeed(item, { reviewStatus: "dismissed", isSaved: false });
      void refreshFeed({ invalidateCache: true });

      await finishDismissTransition({
        item,
        seq,
        snapshotKey,
        wasSelected,
        fallbackNeighbour,
      });
    },
    [
      cancelPendingSaveAdvance,
      displayData.items,
      filterKey,
      finishDismissTransition,
      notify,
      optimisticallyPatchFeed,
      pinnedReaderItem,
      refreshFeed,
      selectedItem,
      toast,
    ],
  );

  const handleUnarchive = useCallback(
    (item: NewsItemDto) => {
      void decide(item, { isArchived: false, ...versionOptions([item]) }, "Đã đưa lại Đã lưu");
    },
    [decide]
  );

  const handleQuickCardSave = useCallback(
    (item: NewsItemDto) => {
      if (saveActionIdRef.current === item.id || dismissActionIdRef.current === item.id) return;
      const { patch, nextSaved } = buildToggleSaveAction(item);
      try {
        void decide(
          item,
          { ...patch, ...restoreOptions([item]) },
          nextSaved ? "Đã lưu tin" : "Đã bỏ lưu tin",
        );
      } catch (error) {
        report(error);
      }
    },
    [decide, report],
  );

  const handleQuickCardDismiss = useCallback(
    (item: NewsItemDto) => {
      if (saveActionIdRef.current === item.id || dismissActionIdRef.current === item.id) return;
      void decide(
        item,
        { reviewStatus: "dismissed", isSaved: false, ...versionOptions([item]) },
        "Đã bỏ qua tin",
      );
    },
    [decide],
  );

  const handleDelete = useCallback(
    async (item: NewsItemDto) => {
      cancelPendingSaveAdvance();
      const neighbour =
        findNeighbourItem(displayData.items, item.id) ??
        (pinnedReaderItem?.id === item.id ? (displayData.items[0] ?? null) : null);
      const wasSelected = selectedItem?.id === item.id;
      setDeletingId(item.id);
      try {
        await newsService.deleteNewsItem(item.id);
        await refreshFeed({ invalidateCache: true });
        toast("Đã xoá bài", "success");
        if (wasSelected) {
          pendingScrollItemIdRef.current = neighbour?.id ?? null;
          latestSelectedIdRef.current = neighbour?.id ?? null;
          setDidSwitchSelection(true);
          setPinnedReaderItem(null);
          setSelectedItemId(neighbour?.id ?? null);
          if (!neighbour) setIsPanelOpenOnNarrow(false);
        }
      } catch (error) {
        toast(
          error instanceof Error ? error.message : "Không thể xoá bài tin.",
          "error"
        );
      } finally {
        setDeletingId(null);
      }
    },
    [
      cancelPendingSaveAdvance,
      displayData.items,
      pinnedReaderItem?.id,
      refreshFeed,
      selectedItem,
      toast,
    ]
  );

  const handleRetry = useCallback(
    async (item: NewsItemDto) => {
      setRetryingId(item.id);
      try {
        await newsService.reingestNewsItem(item.id, false);
        await refreshFeed({ invalidateCache: true });
      } catch (error) {
        toast(
          error instanceof Error ? error.message : "Không thể tóm tắt lại bài tin.",
          "error"
        );
      } finally {
        setRetryingId(null);
      }
    },
    [refreshFeed, toast]
  );

  const handleResummarize = useCallback(
    async (item: NewsItemDto, preset?: Parameters<typeof newsService.resummarizeNewsItem>[1]) => {
      setRetryingId(item.id);
      try {
        const res = await newsService.resummarizeNewsItem(item.id, preset);
        await refreshFeed({ invalidateCache: true });
        toast(
          res.mode === "summarize"
            ? "Đã xếp hàng tóm tắt lại từ bản lưu"
            : "Đã xếp hàng quét & tóm tắt lại",
          "success"
        );
      } catch (error) {
        toast(
          error instanceof Error ? error.message : "Không thể tóm tắt lại bài tin.",
          "error"
        );
      } finally {
        setRetryingId(null);
      }
    },
    [refreshFeed, toast]
  );

  const handleAnalyzePass = useCallback(
    async (
      item: NewsItemDto,
      passType: Parameters<typeof newsService.runNewsAnalysisPass>[1]["passType"],
      preset?: Parameters<typeof newsService.runNewsAnalysisPass>[1]["preset"]
    ) => {
      setRetryingId(item.id);
      try {
        const res = await newsService.runNewsAnalysisPass(item.id, { passType, preset });
        await refreshFeed({ invalidateCache: true });
        toast(
          res.mode === "summarize"
            ? "Đã xếp hàng tạo phiên bản tóm tắt mới (giữ nguyên bản cũ)"
            : "Đã xếp hàng bóc tách bổ sung & tóm tắt (giữ nguyên bản cũ)",
          "success"
        );
      } catch (error) {
        toast(
          error instanceof Error ? error.message : "Không thể chạy lượt phân tích tiếp theo.",
          "error"
        );
      } finally {
        setRetryingId(null);
      }
    },
    [refreshFeed, toast]
  );

  const handleActivateAnalysis = useCallback(
    async (item: NewsItemDto, analysisId: string) => {
      setBusyItemId(item.id);
      try {
        await newsService.activateNewsAnalysis(item.id, analysisId);
        await refreshFeed({ invalidateCache: true });
        toast("Đã đặt phiên bản này làm bản hiển thị chính.", "success");
      } catch (error) {
        toast(
          error instanceof Error ? error.message : "Không thể đổi phiên bản hiển thị chính.",
          "error"
        );
      } finally {
        setBusyItemId(null);
      }
    },
    [refreshFeed, toast]
  );

  const handleOpenPaste = useCallback(() => setIsPasteOpen(true), []);
  const handleFocusSearch = useCallback(() => {
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, []);
  const handleToggleShortcutsHelp = useCallback(() => {
    setIsShortcutsOpen((open) => !open);
  }, []);
  const handleShortcutView = useCallback(
    (nextView: NewsFeedView) => {
      setLoadError(null);
      setDidSwitchSelection(true);
      setPinnedReaderItem(null);
      setIsSelectionMode(false);
      setCheckedIds(EMPTY_ID_SET);
      setLimit(DEFAULT_PAGE_LIMIT);
      setShelfFilter({});
      void setView(nextView);
    },
    [setView, setShelfFilter],
  );
  const handleShortcutOpenExternal = useCallback(
    (target: NewsItemDto) => {
      if (target.reviewStatus !== "dismissed" && target.readState === "unread") {
        void applyReadStateUpdate(target, "read");
      }
    },
    [applyReadStateUpdate]
  );

  // Silent by the Owner's choice: only a failure shows a toast
  const handleDoubleArrow = useCallback(
    (key: DoubleArrowKey, target: NewsItemDto) => {
      const act = key === "ArrowDown" ? handleDismiss : handleStaySave;
      void act(target, { isSilent: true });
    },
    [handleDismiss, handleStaySave]
  );

  // Keyboard shortcuts: J/K or Left/Right navigate, S or Up twice save, X or Down twice dismiss, O open external, N paste, / search, 1-5 tabs, ? help
  useNewsFeedShortcuts({
    isModalOpen: isPasteOpen || isSourcesOpen || isProcessOpen,
    isShortcutsOpen,
    isReaderOpen: isPanelVisible,
    selectedItem,
    busyItemId: busyItemId ?? dismissAction?.id ?? saveAction?.id ?? null,
    onOpenPaste: handleOpenPaste,
    onNavigate: selectByOffset,
    onToggleSave: handleToggleSave,
    onDismiss: (target) => void handleDismiss(target),
    onDoubleArrow: handleDoubleArrow,
    onOpenExternal: handleShortcutOpenExternal,
    onFocusSearch: handleFocusSearch,
    onSelectView: handleShortcutView,
    onToggleShortcutsHelp: handleToggleShortcutsHelp,
  });

  const handleUpdateTags = useCallback(
    async (item: NewsItemDto, nextTags: string[]) => {
      await applyItemUpdate(item.id, { tags: nextTags }, "Đã cập nhật tag");
    },
    [applyItemUpdate]
  );

  const handleUpdateNote = useCallback(
    async (item: NewsItemDto, personalNote: string | null) => {
      await applyItemUpdate(item.id, { personalNote }, "Đã lưu ghi chú");
    },
    [applyItemUpdate]
  );

  const handleUpdateSummary = useCallback(
    async (
      item: NewsItemDto,
      patch: { title: string; tldr: string | null; takeaways: string[] }
    ) => {
      await applyItemUpdate(item.id, patch, "Đã cập nhật tóm tắt");
    },
    [applyItemUpdate]
  );

  const handleMarkAllRead = useCallback(async () => {
    if (isMarkingRead) return;
    setIsMarkingRead(true);
    try {
      const { updated } = await newsService.markNewsItemsAsRead({
        view,
        origin: parseValidOrigin(origin),
        tag: tag.trim().toLowerCase() || undefined,
        contentType: validContentType,
        sourceId: normalizeOptionalFilter(sourceId),
        topicSlug: normalizeOptionalFilter(topicSlug.toLowerCase()),
        ingestStatus: validIngestStatus,
      });
      await refreshFeed({ invalidateCache: true });
      toast(updated > 0 ? `Đã đánh dấu đã đọc ${updated} tin` : "Không có tin chưa đọc", "success");
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Không thể đánh dấu đã đọc.",
        "error"
      );
    } finally {
      setIsMarkingRead(false);
    }
  }, [
    isMarkingRead,
    origin,
    refreshFeed,
    sourceId,
    tag,
    toast,
    topicSlug,
    validContentType,
    validIngestStatus,
    view,
  ]);

  const handleReingestBlocked = useCallback(async () => {
    if (isReingestingBlocked) return;
    setIsReingestingBlocked(true);
    try {
      const { count } = await newsService.reingestBlockedNewsItems({ skipWake: false });
      await refreshFeed({ invalidateCache: true });
      toast(
        count > 0
          ? `Đã đưa ${count} tin bị chặn IP vào hàng đợi thử lại`
          : "Không có tin bị chặn IP cần thử lại",
        "success"
      );
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Không thể thử lại các tin bị chặn IP.",
        "error"
      );
    } finally {
      setIsReingestingBlocked(false);
    }
  }, [isReingestingBlocked, refreshFeed, toast]);

  const handleLoadMore = useCallback(async () => {
    if (isLoadingMoreRef.current) return;
    const nextCursor = displayData.nextCursor;
    if (!nextCursor) {
      setIsLoadingMore(true);
      setLimit((prev) => Math.min(prev + DEFAULT_PAGE_LIMIT, 300));
      return;
    }
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    const keyAtStart = filterKey;
    try {
      const nextPage = await newsService.fetchNewsFeed({
        ...currentQueryParams,
        cursor: nextCursor,
      });
      if (keyAtStart !== latestFilterKeyRef.current) return;
      const mergeResponse = (prev: NewsFeedResponseDto): NewsFeedResponseDto => {
        const seenIds = new Set(prev.items.map((item) => item.id));
        const appended = nextPage.items.filter((item) => !seenIds.has(item.id));
        return {
          ...nextPage,
          items: [...prev.items, ...appended],
          duplicateTitles: { ...prev.duplicateTitles, ...nextPage.duplicateTitles },
        };
      };
      setData((prev) => mergeResponse(prev));
      setFeedCache((prev) =>
        prev[keyAtStart] ? { ...prev, [keyAtStart]: mergeResponse(prev[keyAtStart]) } : prev
      );
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Không thể tải thêm tin.",
        "error"
      );
    } finally {
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [currentQueryParams, displayData.nextCursor, filterKey, toast]);

  useEffect(() => {
    handleLoadMoreRef.current = handleLoadMore;
  }, [handleLoadMore]);

  const handleOpenExternal = useCallback(
    (item: NewsItemDto) => {
      if (item.reviewStatus !== "dismissed" && item.readState === "unread") {
        void applyReadStateUpdate(item, "read");
      }
    },
    [applyReadStateUpdate]
  );

  // useCallback: renderReaderPanel below is memoized on its handlers
  const handleSendToLesson = useCallback((item: NewsItemDto) => {
    if (
      item.linkedLessons?.length &&
      !window.confirm("Bài đã được dùng trong Lesson. Tiếp tục để đối chiếu và chọn nội dung mới?")
    )
      return;
    setProcessShortcutItem(item);
    setIsProcessOpen(true);
  }, []);

  const handleOpenProcess = () => {
    setProcessShortcutItem(null);
    setIsProcessOpen(true);
  };

  const handleSearchChange = useCallback(
    (next: string) => {
      setDidSwitchSelection(true);
      setLimit(DEFAULT_PAGE_LIMIT);
      void setQ(next);
    },
    [setQ]
  );

  const handleSelectView = useCallback(
    (nextView: NewsFeedView) => {
      setLoadError(null);
      setDidSwitchSelection(true);
      setPinnedReaderItem(null);
      setIsSelectionMode(false);
      setCheckedIds(EMPTY_ID_SET);
      setLimit(DEFAULT_PAGE_LIMIT);
      setShelfFilter({});
      void setView(nextView);
    },
    [setView, setShelfFilter],
  );

  const handleToggleSelectionMode = useCallback(() => {
    setIsSelectionMode((prev) => {
      if (prev) setCheckedIds(EMPTY_ID_SET);
      return !prev;
    });
  }, []);

  const handleToggleSelectItem = useCallback((itemId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else if (next.size < 50) next.add(itemId);
      return next;
    });
  }, []);

  const handleSelectAllVisible = useCallback(() => {
    setCheckedIds(new Set(displayData.items.slice(0, 50).map((item) => item.id)));
  }, [displayData.items]);

  const handleClearSelection = useCallback(() => {
    setCheckedIds(EMPTY_ID_SET);
    setIsSelectionMode(false);
  }, []);

  const handleBulkAction = useCallback(
    async (action: BulkNewsActionType) => {
      const ids = Array.from(checkedIds);
      if (ids.length === 0 || isBulkBusy) return;
      setIsBulkBusy(true);
      try {
        const items = displayData.items.filter((it) => checkedIds.has(it.id));
        if (items.length !== ids.length) throw new Error("Danh sách đã thay đổi. Chọn lại bài.");
        if (action === "save" && (view === "savedArchived" || view === "dismissed")) {
          if (await move(items, "saved")) handleClearSelection();
          return;
        }
        const opts = action === "save" ? restoreOptions(items) : versionOptions(items);
        const res = opts.versions
          ? await newsService.bulkNewsAction(ids, action, opts)
          : await newsService.bulkNewsAction(ids, action);
        await refreshFeed({ invalidateCache: true });
        setCheckedIds(EMPTY_ID_SET);
        setIsSelectionMode(false);
        const labels: Record<BulkNewsActionType, string> = {
          save: `Đã lưu ${res.affectedCount} bài`,
          dismiss: `Đã bỏ qua ${res.affectedCount} bài`,
          mark_read: `Đã đánh dấu đã đọc ${res.affectedCount} bài`,
          reingest: `Đã đưa ${res.affectedCount} bài vào hàng đợi`,
          delete: `Đã xoá ${res.affectedCount} bài`,
          stage_ide: `Đã đẩy ${res.affectedCount} bài vào hàng đợi IDE`,
          unstage_ide: `Đã gỡ ${res.affectedCount} bài khỏi hàng đợi IDE`,
        };
        notify(labels[action], res.undoIds);
      } catch (error) {
        toast(error instanceof Error ? error.message : "Không thể xử lý hàng loạt.", "error");
      } finally {
        setIsBulkBusy(false);
      }
    },
    [
      checkedIds,
      isBulkBusy,
      refreshFeed,
      toast,
      displayData.items,
      handleClearSelection,
      move,
      notify,
      view,
    ],
  );

  const handleDismissRelated = useCallback(
    (related: NewsItemDto[]) => {
      setCheckedIds(new Set(related.slice(0, 50).map((it) => it.id)));
      setIsSelectionMode(true);
      toast("Kiểm tra các bài cùng sự kiện, bỏ chọn bài muốn giữ rồi bấm Bỏ qua.", "success");
    },
    [toast],
  );

  const handleSelectTag = useCallback(
    (clickedTag: string) => {
      setLimit(DEFAULT_PAGE_LIMIT);
      void setTag(tag === clickedTag ? "" : clickedTag);
    },
    [setTag, tag]
  );

  const handleSelectContentType = useCallback(
    (clickedType: string) => {
      setLimit(DEFAULT_PAGE_LIMIT);
      void setContentType(contentType === clickedType ? "" : clickedType);
    },
    [contentType, setContentType]
  );

  const handleSelectSignalLevel = useCallback(
    (clickedLevel: SignalLevel) => {
      setLimit(DEFAULT_PAGE_LIMIT);
      void setSignalLevel(validSignalLevel === clickedLevel ? "" : clickedLevel);
    },
    [setSignalLevel, validSignalLevel]
  );

  const handleSelectSourceId = useCallback(
    (clickedSourceId: string) => {
      setLimit(DEFAULT_PAGE_LIMIT);
      void setSourceId(sourceId === clickedSourceId ? "" : clickedSourceId);
    },
    [setSourceId, sourceId]
  );

  const normalizedTopicSlug = topicSlug.trim().toLowerCase();

  const handleSelectTopicSlug = useCallback(
    (clickedTopicSlug: string) => {
      setLimit(DEFAULT_PAGE_LIMIT);
      const next = clickedTopicSlug.trim().toLowerCase();
      void setTopicSlug(!next || normalizedTopicSlug === next ? "" : next);
    },
    [normalizedTopicSlug, setTopicSlug]
  );

  const handleSelectIngestStatus = useCallback(
    (clickedStatus: IngestStatus) => {
      setLimit(DEFAULT_PAGE_LIMIT);
      void setIngestStatus(validIngestStatus === clickedStatus ? "" : clickedStatus);
    },
    [setIngestStatus, validIngestStatus]
  );

  const handleCycleSort = useCallback(() => {
    setLimit(DEFAULT_PAGE_LIMIT);
    let nextSort: NewsFeedSort = "latest";
    if (sort === "latest") {
      nextSort = "published_desc";
    } else if (sort === "published_desc") {
      nextSort = "curated_first";
    }
    void setSort(nextSort);
  }, [setSort, sort]);

  const handleToggleUnreadFilter = useCallback(() => {
    setLimit(DEFAULT_PAGE_LIMIT);
    void setReadState(validReadState === "unread" ? "" : "unread");
  }, [setReadState, validReadState]);

  const handleCheckWorkerHealth = useCallback(async () => {
    setIsCheckingWorker(true);
    try {
      const health = await newsService.fetchNewsWorkerHealth();
      setWorkerHealth(health);
    } finally {
      setIsCheckingWorker(false);
    }
  }, []);

  const handleOpenSources = useCallback(() => {
    setIsSourcesOpen(true);
    void newsService
      .fetchNewsSources()
      .then((res) => setSources(res.sources))
      .catch(() => {
        // Keep current sources snapshot if background refresh fails
      });
  }, []);

  const activeFilterCount = [
    origin,
    tag,
    sourceId,
    normalizedTopicSlug,
    validIngestStatus ?? "",
    validContentType ?? "",
    validSignalLevel ?? "",
    validReadState ?? "",
    sort !== "latest" ? sort : "",
  ].filter(Boolean).length;

  const isTabView = TAB_VIEWS.some((tab) => tab.id === view);
  const emptyMessage = resolveEmptyMessage(view, Boolean(q || activeFilterCount > 0));
  const isFeedEmpty =
    !loadError &&
    !isLoading &&
    !isSwitchingView &&
    !selectedItem &&
    displayData.items.length === 0;

  const clearFilters = useCallback(() => {
    setShelfFilter({});
    setLimit(DEFAULT_PAGE_LIMIT);
    void setOrigin("");
    void setTag("");
    void setSourceId("");
    void setTopicSlug("");
    void setIngestStatus("");
    void setContentType("");
    void setSignalLevel("");
    void setReadState("");
    void setSort("latest");
  }, [
    setShelfFilter,
    setContentType,
    setIngestStatus,
    setOrigin,
    setReadState,
    setSignalLevel,
    setSort,
    setSourceId,
    setTag,
    setTopicSlug,
  ]);

  const resetAllFiltersAndSearch = useCallback(() => {
    setLimit(DEFAULT_PAGE_LIMIT);
    void setQ("");
    clearFilters();
  }, [clearFilters, setQ]);

  /** Opens another item (e.g. a possible duplicate) in the reader, widening the list when it is filtered out. */
  const handleOpenItem = useCallback(
    (itemId: string) => {
      pendingScrollItemIdRef.current = itemId;
      setDidSwitchSelection(true);
      setSelectedItemId(itemId);
      setPinnedReaderItem(null);
      setIsPanelOpenOnNarrow(true);
      if (displayData.items.some((row) => row.id === itemId)) return;
      clearFilters();
      void setQ("");
      handleSelectView("all");
    },
    [clearFilters, displayData.items, handleSelectView, setQ]
  );

  const clearSingleFilter = useCallback(
    (field: ClearableFilterField) => {
      setLimit(DEFAULT_PAGE_LIMIT);
      const resetMap: Record<ClearableFilterField, () => void> = {
        readState: () => void setReadState(""),
        origin: () => void setOrigin(""),
        sourceId: () => void setSourceId(""),
        topicSlug: () => void setTopicSlug(""),
        ingestStatus: () => void setIngestStatus(""),
        contentType: () => void setContentType(""),
        signalLevel: () => void setSignalLevel(""),
        tag: () => void setTag(""),
        sort: () => void setSort("latest"),
      };
      resetMap[field]();
    },
    [
      setContentType,
      setIngestStatus,
      setOrigin,
      setReadState,
      setSignalLevel,
      setSort,
      setSourceId,
      setTag,
      setTopicSlug,
    ]
  );

  const workerStatus = getWorkerStatusMeta(workerHealth);
  const currentTab = TAB_VIEWS.find((tab) => tab.id === view);
  const sourceTopicOptions = useMemo(
    () =>
      buildSourceTopicFilterOptions(
        sources,
        initialTopics,
        normalizedTopicSlug,
        displayData.topicCounts
      ),
    [displayData.topicCounts, initialTopics, normalizedTopicSlug, sources]
  );
  const topicBadgeBySourceId = useMemo(() => {
    const titleBySlug = new Map(
      initialTopics.map((topic) => [topic.slug.toLowerCase(), topic.title])
    );
    const map = new Map<string, NewsCardTopicBadge>();
    for (const src of sources) {
      const slug = src.defaultTopicSlug?.trim().toLowerCase();
      if (!slug) continue;
      map.set(src.id, { slug, title: titleBySlug.get(slug) ?? slug });
    }
    return map;
  }, [initialTopics, sources]);
  const sourceNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const src of sources) {
      const name = src.name.trim();
      if (name) map.set(src.id, name);
    }
    return map;
  }, [sources]);
  const selectedSourceName = useMemo(
    () => sources.find((s) => s.id === sourceId)?.name,
    [sourceId, sources]
  );
  const selectedTopicTitle = useMemo(
    () =>
      initialTopics.find((t) => t.slug.toLowerCase() === normalizedTopicSlug)?.title ??
      sourceTopicOptions.find((t) => t.slug === normalizedTopicSlug)?.title,
    [initialTopics, normalizedTopicSlug, sourceTopicOptions]
  );
  const activeFilterChips = useMemo(
    () =>
      buildActiveFilterChips({
        origin,
        validReadState,
        validContentType,
        validSignalLevel,
        tag,
        sourceId,
        sourceName: selectedSourceName,
        topicSlug: normalizedTopicSlug,
        topicTitle: selectedTopicTitle,
        validIngestStatus,
        sort,
        onClearField: clearSingleFilter,
      }),
    [
      clearSingleFilter,
      normalizedTopicSlug,
      origin,
      selectedSourceName,
      selectedTopicTitle,
      sort,
      sourceId,
      tag,
      validContentType,
      validSignalLevel,
      validIngestStatus,
      validReadState,
    ]
  );

  const renderReaderPanel = useCallback(
    (
      item: NewsItemDto,
      animateMount = true,
      options?: {
        hideDecisionBar?: boolean;
        onSwipeDismiss?: (target: NewsItemDto) => void;
        onSwipeNext?: (target: NewsItemDto) => void;
        onSwipePrev?: (target: NewsItemDto) => void;
      },
    ) => {
      const idx = displayData.items.findIndex((row) => row.id === item.id);
      const nextItem =
        options?.onSwipeNext && idx >= 0 && idx + 1 < displayData.items.length
          ? displayData.items[idx + 1]
          : null;
      const prevItem = options?.onSwipePrev && idx > 0 ? displayData.items[idx - 1] : null;
      const nextItemSourceName = nextItem?.sourceId
        ? sourceNameById.get(nextItem.sourceId)
        : undefined;
      const prevItemSourceName = prevItem?.sourceId
        ? sourceNameById.get(prevItem.sourceId)
        : undefined;
      const navigationMeta: ReaderNavigationMeta | undefined =
        idx >= 0 && displayData.items.length > 0
          ? {
              currentIndex: idx,
              totalCount: displayData.items.length,
            }
          : undefined;
      const sourceName = item.sourceId ? sourceNameById.get(item.sourceId) : undefined;

      return (
        <NewsReaderPanel
          key={item.id}
          animateMount={animateMount}
          sourceName={sourceName}
          navigationMeta={navigationMeta}
          onDoubleTapSave={(target) => void handleStaySave(target)}
          onSwipeDismiss={options?.onSwipeDismiss}
          onSwipeNext={options?.onSwipeNext}
          onSwipePrev={options?.onSwipePrev}
          nextItem={nextItem}
          nextItemSourceName={nextItemSourceName}
          prevItem={prevItem}
          prevItemSourceName={prevItemSourceName}
          hideDecisionBar={options?.hideDecisionBar}
          item={item}
          duplicateTitle={
            item.possibleDuplicateOfId
              ? displayData.duplicateTitles[item.possibleDuplicateOfId]
              : undefined
          }
          isUpdating={busyItemId === item.id}
          isDeleting={deletingId === item.id}
          isRetrying={retryingId === item.id}
          isDismissing={dismissAction?.id === item.id && dismissAction.phase === "dismissing"}
          saveStage={saveAction?.id === item.id ? saveAction.phase : null}
          saveTarget={saveAction?.id === item.id ? saveAction.targetSaved : undefined}
          animateSaveEnter={enteredItem?.id === item.id && enteredItem.mode === "save"}
          dismissStage={dismissAction?.id === item.id ? dismissAction.phase : null}
          animateDismissEnter={enteredItem?.id === item.id && enteredItem.mode === "dismiss"}
          onToggleRead={handleToggleRead}
          onToggleSave={handleToggleSave}
          onLifecycleChange={refreshLifecycle}
          onUnarchive={handleUnarchive}
          onDismiss={(target) => void handleDismiss(target)}
          onDelete={handleDelete}
          onUpdateTags={handleUpdateTags}
          onUpdateNote={handleUpdateNote}
          onUpdateSummary={handleUpdateSummary}
          onOpenExternal={handleOpenExternal}
          onSendToLesson={handleSendToLesson}
          onOpenItem={handleOpenItem}
          onRetry={handleRetry}
          onResummarize={(target, preset) => void handleResummarize(target, preset)}
          onAnalyzePass={(target, passType, preset) =>
            void handleAnalyzePass(target, passType, preset)
          }
          onActivateAnalysis={(target, analysisId) =>
            void handleActivateAnalysis(target, analysisId)
          }
        />
      );
    },
    [
      busyItemId,
      deletingId,
      dismissAction,
      displayData.duplicateTitles,
      displayData.items,
      enteredItem,
      handleActivateAnalysis,
      handleAnalyzePass,
      handleDelete,
      handleDismiss,
      handleOpenExternal,
      handleOpenItem,
      handleResummarize,
      handleRetry,
      handleSendToLesson,
      handleStaySave,
      handleToggleRead,
      handleToggleSave,
      handleUnarchive,
      refreshLifecycle,
      handleUpdateNote,
      handleUpdateSummary,
      handleUpdateTags,
      retryingId,
      saveAction,
      sourceNameById,
    ],
  );

  const renderDesktopReader = useCallback(
    (item: NewsItemDto) => renderReaderPanel(item, didSwitchSelection),
    [didSwitchSelection, renderReaderPanel]
  );

  const handleSwipeAdjacent = useCallback(
    (current: NewsItemDto, offset: 1 | -1) => {
      const idx = displayData.items.findIndex((row) => row.id === current.id);
      const targetIdx = idx + offset;
      if (idx < 0 || targetIdx < 0 || targetIdx >= displayData.items.length) return;
      const targetItem = displayData.items[targetIdx];
      pendingScrollItemIdRef.current = targetItem.id;
      setDidSwitchSelection(true);
      setSelectedItemId(targetItem.id);
      maybePrefetchNextPage(targetIdx);
    },
    [displayData.items, maybePrefetchNextPage]
  );

  const renderDrawerReader = useCallback(
    (item: NewsItemDto) =>
      renderReaderPanel(item, false, {
        hideDecisionBar: !item.archivedAt && item.reviewStatus !== "dismissed",
        onSwipeDismiss: (target) => void handleDismiss(target),
        onSwipeNext: (target) => handleSwipeAdjacent(target, 1),
        onSwipePrev: (target) => handleSwipeAdjacent(target, -1),
      }),
    [handleDismiss, handleSwipeAdjacent, renderReaderPanel],
  );

  // Warm top 3 feed covers on list load, and decode asymmetric [-1, +3] window around active item
  useEffect(() => {
    if (typeof window === "undefined" || displayData.items.length === 0) return;
    const activeIdx = selectedItem
      ? displayData.items.findIndex((row) => row.id === selectedItem.id)
      : -1;
    preloadNewsThumbnails(
      buildThumbPreloadWindow(displayData.items, activeIdx, toSafeHttpHref)
    );
  }, [displayData.items, selectedItem]);

  const getItemLabel = useCallback((item: NewsItemDto) => item.title, []);
  const isOverlayOpen =
    isNarrowDrawerOpen ||
    isPasteOpen ||
    isSourcesOpen ||
    isFilterOpen ||
    isProcessOpen ||
    isShortcutsOpen;

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-x-hidden">
      <SwipeBackNavigator href="/" enabled={!isOverlayOpen} label="Về CGent" />
      <NewsFeedHeader
        isInert={isNarrowDrawerOpen}
        view={view}
        counts={displayData.counts}
        fallbackCount={displayData.items.length}
        filteredCount={displayData.items.length}
        hasActiveFilter={activeFilterCount > 0 || Boolean(q.trim())}
        activeFilterCount={activeFilterCount}
        isFilterOpen={isFilterOpen}
        q={q}
        searchInputRef={searchInputRef}
        workerStatus={workerStatus}
        isCheckingWorker={isCheckingWorker}
        activeJobsCount={activeJobsCount}
        onCheckWorkerHealth={() => void handleCheckWorkerHealth()}
        onToggleFilterOpen={() => setIsFilterOpen((open) => !open)}
        onOpenSources={handleOpenSources}
        onSelectView={handleSelectView}
        onSearchChange={handleSearchChange}
      />

      <div className="flex min-h-0 flex-1">
        <NewsLeftSidebar
          isInert={isNarrowDrawerOpen}
          view={view}
          counts={displayData.counts}
          sourcesCount={sources.length}
          isFilterOpen={isFilterOpen}
          isSourcesOpen={isSourcesOpen}
          activeFilterCount={activeFilterCount}
          onSelectView={handleSelectView}
          onOpenPaste={handleOpenPaste}
          onToggleFilterOpen={() => setIsFilterOpen((open) => !open)}
          onOpenSources={handleOpenSources}
        />

        <section
          aria-label="Danh sách tin"
          inert={isNarrowDrawerOpen || undefined}
          aria-hidden={isNarrowDrawerOpen || undefined}
          className={cn(
            "relative flex w-full min-w-0 flex-1 flex-col bg-background",
            !isFeedEmpty && "border-r border-border/80 xl:w-96 xl:flex-none 2xl:w-[26rem]",
          )}
        >
          {isSwitchingView && !loadError && !isLoadingMore && (
            <div aria-hidden="true" className="news-feed-loading-hairline hidden lg:block">
              <div className="news-feed-loading-hairline-bar" />
            </div>
          )}
          <NewsTopicQuickStrip
            options={sourceTopicOptions}
            activeSlug={normalizedTopicSlug}
            onSelect={handleSelectTopicSlug}
          />
          <NewsActiveFilterStrip
            chips={activeFilterChips}
            leftBorderClass={currentTab?.leftBorderClass ?? "border-l-[var(--editorial-accent)]"}
          />
          <NewsViewContextStrip
            view={view}
            savedCount={displayData.counts.saved}
            unreadInListCount={displayData.items.filter((it) => it.readState === "unread").length}
            partialCount={displayData.counts.blocked ?? 0}
            hasItems={displayData.items.length > 0}
            isMarkingRead={isMarkingRead}
            isReingestingBlocked={isReingestingBlocked}
            selectionMode={isSelectionMode}
            onToggleSelectionMode={handleToggleSelectionMode}
            onOpenProcess={handleOpenProcess}
            onMarkAllRead={() => void handleMarkAllRead()}
            onReingestBlocked={() => void handleReingestBlocked()}
          />
          {["savedArchived", "dismissed"].includes(view) && (
            <ShelfTools
              params={currentQueryParams}
              selected={displayData.items.filter((it) => checkedIds.has(it.id))}
              refresh={refreshLifecycle}
              clear={handleClearSelection}
              change={(next) => {
                setShelfFilter(next);
                setLimit(DEFAULT_PAGE_LIMIT);
                handleClearSelection();
              }}
              onProcess={(items) => {
                if (
                  items.some((it) => it.linkedLessons?.length) &&
                  !window.confirm(
                    "Có nguồn đã dùng trong Lesson. Tiếp tục đối chiếu trước khi ghi?",
                  )
                )
                  return;
                setArchiveBatch(items);
                handleOpenProcess();
              }}
            />
          )}
          {isSelectionMode && (
            <NewsBulkActionBar
              items={displayData.items.filter(item=>checkedIds.has(item.id))}
              view={view}
              selectedCount={checkedIds.size}
              totalVisibleCount={displayData.items.length}
              isBusy={isBulkBusy}
              onSelectAll={handleSelectAllVisible}
              onClearSelection={handleClearSelection}
              onAction={(action) => void handleBulkAction(action)}
            />
          )}
          <div
            ref={listScrollRef}
            className={resolveListScrollClass(isFeedEmpty, isLoading, showSwitchSkeleton)}
          >
            {!isTabView && (
              <div className="mx-auto flex w-full max-w-3xl shrink-0 items-center justify-between gap-2 px-4 pt-3 text-sm sm:px-6 xl:max-w-none xl:px-3.5">
                <span className="font-medium text-foreground">
                  {EXTRA_VIEW_LABELS[view] ?? view}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => handleSelectView("inbox")}
                  className="gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Inbox className="size-3.5" aria-hidden="true" />
                  <span>Về Chờ xử lý</span>
                </Button>
              </div>
            )}

            <NewsFeedMainState
              view={view}
              loadError={loadError}
              isLoading={isLoading}
              isSwitchingView={isSwitchingView}
              showSwitchSkeleton={showSwitchSkeleton}
              isLoadingMore={isLoadingMore}
              displayData={displayData}
              emptyMessage={emptyMessage}
              hasClearableFilters={Boolean(q || activeFilterCount > 0)}
              isPanelVisible={isPanelVisible}
              selectedItemId={selectedItem?.id}
              freshCardIds={freshCardIds}
              readyCardIds={readyCardIds}
              selectionMode={isSelectionMode}
              checkedIds={checkedIds}
              topicBadgeBySourceId={normalizedTopicSlug ? undefined : topicBadgeBySourceId}
              detectedTech={initialDetectedTech}
              onRetry={() => void refreshFeed({ showLoading: true })}
              onResetFilters={resetAllFiltersAndSearch}
              onOpenPaste={handleOpenPaste}
              onSelectItem={handleSelectItem}
              onToggleSelect={handleToggleSelectItem}
              onQuickSave={handleQuickCardSave}
              onQuickDismiss={view === "dismissed" ? undefined : handleQuickCardDismiss}
              onDismissRelated={handleDismissRelated}
              onOpenExternal={handleOpenExternal}
              onLoadMore={() => void handleLoadMore()}
            />
          </div>
          <FloatingMenuBubble
            visible={
              view === "saved" &&
              displayData.counts.saved > 0 &&
              !isNarrowDrawerOpen &&
              !isProcessOpen
            }
            onOpen={handleOpenProcess}
            label={`Process tuần (${displayData.counts.saved} bài)`}
            text="Process tuần"
            icon={Sparkles}
            badge={
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary/12 px-1.5 py-0.5 text-xs font-semibold leading-none text-primary tabular-nums">
                {displayData.counts.saved}
              </span>
            }
            storageKey="crisne:news-process-bubble-pos"
            defaultSide="right"
            defaultOffsetY={76}
            marginBottom={76}
          />
          <NewsBottomStatusDock
            isInert={isNarrowDrawerOpen}
            view={view}
            counts={displayData.counts}
            filteredCount={displayData.items.length}
            hasActiveFilter={activeFilterCount > 0 || Boolean(q.trim())}
            onSelectView={handleSelectView}
            onOpenPaste={handleOpenPaste}
          />
        </section>

        {!isFeedEmpty && (
          <NewsReaderSlot
            isWide={isWide}
            isSwitchingView={isSwitchingView}
            showSwitchSkeleton={showSwitchSkeleton}
            selectedItem={selectedItem}
            hasItems={displayData.items.length > 0}
            hasLoadError={Boolean(loadError)}
            isLoading={isLoading}
            renderReaderPanel={renderDesktopReader}
          />
        )}
      </div>

      <MobileNewsDrawer
        open={isNarrowDrawerOpen}
        item={selectedItem}
        label={getItemLabel}
        isDismissing={Boolean(selectedItem && dismissAction?.id === selectedItem.id)}
        onClose={handleCloseNarrowDrawer}
      >
        {renderDrawerReader}
      </MobileNewsDrawer>

      <QuickPasteDialog
        open={isPasteOpen}
        onClose={() => setIsPasteOpen(false)}
        onIngested={() => void refreshFeed({ invalidateCache: true })}
      />

      <ProcessNewsSheet
        open={isProcessOpen}
        sources={sources}
        {...buildProcessSheetInput(displayData.items, processShortcutItem, archiveBatch)}
        onClose={() => {
          setArchiveBatch([]);
          setIsProcessOpen(false);
          setProcessShortcutItem(null);
        }}
        onDeleteItem={async (target) => {
          await newsService.deleteNewsItem(target.id);
          await refreshFeed({ invalidateCache: true });
          toast("Đã xoá bài", "success");
        }}
        onCompleted={({ viewAfter, message }) => {
          void refreshFeed({ invalidateCache: true });
          toast(message, "success");
          if (viewAfter) {
            handleSelectView(viewAfter);
          }
        }}
      />

      <SourcesManagerSheet
        open={isSourcesOpen}
        initialSources={sources}
        topics={initialTopics}
        detectedTech={initialDetectedTech}
        onClose={() => setIsSourcesOpen(false)}
        onChanged={() => {
          void refreshFeed({ invalidateCache: true });
          void newsService
            .fetchNewsSources()
            .then((res) => setSources(res.sources))
            .catch(() => {
              // Keep existing count if transient source refresh fails
            });
        }}
      />

      <NewsFilterSheet
        open={isFilterOpen}
        activeFilterCount={activeFilterCount}
        origin={origin}
        validReadState={validReadState}
        sort={sort}
        validContentType={validContentType}
        validSignalLevel={validSignalLevel}
        sourceId={sourceId}
        sources={sources}
        topicSlug={normalizedTopicSlug}
        topics={initialTopics}
        topicCounts={displayData.topicCounts}
        validIngestStatus={validIngestStatus}
        tag={tag}
        tags={displayData.tags}
        onClose={handleCloseFilter}
        onSelectOrigin={(val) => {
          setLimit(DEFAULT_PAGE_LIMIT);
          void setOrigin(val);
        }}
        onToggleUnreadFilter={handleToggleUnreadFilter}
        onCycleSort={handleCycleSort}
        onSelectContentType={handleSelectContentType}
        onSelectSignalLevel={handleSelectSignalLevel}
        onSelectSourceId={handleSelectSourceId}
        onSelectTopicSlug={handleSelectTopicSlug}
        onSelectIngestStatus={handleSelectIngestStatus}
        onSelectTag={handleSelectTag}
        onClearFilters={clearFilters}
      />

      <NewsShortcutsDialog open={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />
    </div>
  );
}
