"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { cn, prefersReducedMotion } from "@/lib/utils";
import { debounce, parseAsString, parseAsStringLiteral, useQueryState } from "nuqs";
import {
  Activity,
  Archive,
  ArrowUpDown,
  BookmarkCheck,
  ChevronDown,
  CircleAlert,
  Clock,
  EyeOff,
  Inbox,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Rss,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { NEWS_CONTENT_TYPE_TAGS } from "@/lib/news/content-type";
import { ENABLE_SEARCH_FEATURES } from "@/lib/search/feature-flag";
import { NAV_BACK } from "@/lib/navigation/transition-types";
import type {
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
} from "@/lib/news/schemas";
import * as newsService from "@/logic/news/newsService";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { DesignMenu } from "@/components/design-menu";
import { ENABLE_DESIGN_SWITCHER } from "@/hooks/use-design";
import { SwipeBackNavigator } from "@/components/ui/swipe-back-navigator";
import { MobileNewsDrawer } from "./MobileNewsDrawer";
import { NewsCard } from "./NewsCard";
import { NewsCompactCard } from "./NewsCompactCard";
import type { NewsDismissStage, NewsSaveStage } from "./NewsDecisionBar";
import { NewsLogo } from "./NewsLogo";
import { NewsReaderPanel, NewsReaderSkeleton, toSafeHttpHref } from "./NewsReaderPanel";
import { NewsFeedListSkeleton } from "./NewsSkeletons";
import { ProcessNewsSheet } from "./ProcessNewsSheet";
import { QuickPasteDialog } from "./QuickPasteDialog";
import { SourcesManagerSheet } from "./SourcesManagerSheet";

interface NewsFeedClientProps {
  initialData: NewsFeedResponseDto;
  initialParams: {
    view: NewsFeedView;
    origin?: NewsOrigin;
    tag?: string;
    contentType?: NewsContentTypeTag;
    readState?: ReadState;
    q?: string;
    sort: NewsFeedSort;
  };
  initialItemId?: string;
  initialSources?: NewsSourceDto[];
  initialSourcesOpen?: boolean;
  initialWorkerHealth?: NewsWorkerHealthDto;
  workerConfigured?: boolean;
}

const DEFAULT_PAGE_LIMIT = 60;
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
const VIEW_VALUES = [
  "inbox",
  "saved",
  "savedArchived",
  "dismissed",
  "all",
  "done",
  "unread",
  "draft",
  "queue",
] as const;
const SORT_VALUES = ["latest", "curated_first"] as const;
const ORIGIN_OPTIONS: { value: "" | NewsOrigin; label: string }[] = [
  { value: "", label: "Tất cả nguồn" },
  { value: "share", label: "Share" },
  { value: "manual", label: "Manual" },
  { value: "cron", label: "RSS" },
];

/** Views rendered in the 5-segment vertical capsule rail and header switcher. */
const TAB_VIEWS: {
  id: NewsFeedView;
  label: string;
  countKey: keyof NewsFeedResponseDto["counts"];
  icon: typeof Inbox;
  iconClass: string;
  activeSegmentClass: string;
  leftBorderClass: string;
}[] = [
  {
    id: "inbox",
    label: "Chờ xử lý",
    countKey: "inbox",
    icon: Inbox,
    iconClass: "text-[var(--status-target)]",
    activeSegmentClass:
      "bg-[var(--status-target-bg)] font-semibold text-[var(--status-target)] ring-1 ring-[var(--status-target-border)] hover:bg-[var(--status-target-bg)] hover:text-[var(--status-target)]",
    leftBorderClass: "border-l-[var(--status-target)]",
  },
  {
    id: "saved",
    label: "Đã lưu",
    countKey: "saved",
    icon: BookmarkCheck,
    iconClass: "text-[var(--status-known)]",
    activeSegmentClass:
      "bg-[var(--status-known-bg)] font-semibold text-[var(--status-known)] ring-1 ring-[var(--status-known-border)] hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)]",
    leftBorderClass: "border-l-[var(--status-known)]",
  },
  {
    id: "savedArchived",
    label: "Lưu trữ",
    countKey: "savedArchived",
    icon: Archive,
    iconClass: "text-[var(--editorial-accent)]",
    activeSegmentClass:
      "bg-[var(--editorial-accent-soft)] font-semibold text-[var(--editorial-accent)] ring-1 ring-[var(--editorial-accent)]/30 hover:bg-[var(--editorial-accent-soft)] hover:text-[var(--editorial-accent)]",
    leftBorderClass: "border-l-[var(--editorial-accent)]",
  },
  {
    id: "dismissed",
    label: "Đã bỏ qua",
    countKey: "dismissed",
    icon: EyeOff,
    iconClass: "text-destructive",
    activeSegmentClass:
      "bg-destructive/10 font-semibold text-destructive ring-1 ring-destructive/25 hover:bg-destructive/10 hover:text-destructive",
    leftBorderClass: "border-l-destructive",
  },
  {
    id: "all",
    label: "Tất cả",
    countKey: "total",
    icon: Layers,
    iconClass: "text-muted-foreground",
    activeSegmentClass:
      "bg-muted font-semibold text-foreground ring-1 ring-border hover:bg-muted hover:text-foreground",
    leftBorderClass: "border-l-border",
  },
];

const EXTRA_VIEW_LABELS: Partial<Record<NewsFeedView, string>> = {
  queue: "Hàng đợi",
  unread: "Chưa đọc",
  done: "Đã xử lý",
  draft: "Bài từ RSS",
};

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
    params.readState ?? "",
    params.q ?? "",
    params.sort ?? "latest",
    String(params.limit ?? DEFAULT_PAGE_LIMIT),
  ].join("|");
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tagName = target.tagName;
  return tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT";
}

type WorkerStatusKey = "ok" | "offline" | "unconfigured" | "unknown";

const TAG_INITIAL_COUNT = 6;
const TAG_STEP_COUNT = 5;

const WORKER_STATUS_META: Record<
  WorkerStatusKey,
  { key: WorkerStatusKey; label: string; shortLabel: string; dotClass: string; badgeClass: string }
> = {
  ok: {
    key: "ok",
    label: "Worker OK",
    shortLabel: "OK",
    dotClass: "bg-[var(--status-known)]",
    badgeClass: "bg-[var(--status-known-bg)] text-[var(--status-known)]",
  },
  offline: {
    key: "offline",
    label: "Worker offline",
    shortLabel: "Offline",
    dotClass: "bg-destructive",
    badgeClass: "bg-destructive/10 text-destructive",
  },
  unconfigured: {
    key: "unconfigured",
    label: "Chưa gắn worker",
    shortLabel: "Chưa gắn",
    dotClass: "bg-muted-foreground/60",
    badgeClass: "bg-muted text-muted-foreground",
  },
  unknown: {
    key: "unknown",
    label: "Worker",
    shortLabel: "Chưa rõ",
    dotClass: "bg-muted-foreground/60",
    badgeClass: "bg-muted text-muted-foreground",
  },
};

function getWorkerStatusMeta(health: NewsWorkerHealthDto | null) {
  const status = health?.status;
  if (status === "ok" || status === "offline" || status === "unconfigured") {
    return WORKER_STATUS_META[status];
  }
  return WORKER_STATUS_META.unknown;
}

function resolveScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "smooth";
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function parseValidOrigin(origin: string): NewsOrigin | undefined {
  if (origin === "cron" || origin === "share" || origin === "manual") return origin;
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

function FilterChipButton({
  isSelected,
  onClick,
  children,
}: {
  isSelected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      size="xs"
      variant={isSelected ? "default" : "outline"}
      onClick={onClick}
      className="h-7 shrink-0 rounded-full px-2.5 text-xs cursor-pointer"
    >
      {children}
    </Button>
  );
}

function useFeedKeyboardShortcuts({
  isModalOpen,
  selectedItem,
  busyItemId,
  onOpenPaste,
  onNavigate,
  onToggleSave,
}: {
  isModalOpen: boolean;
  selectedItem: NewsItemDto | null;
  busyItemId: string | null;
  onOpenPaste: () => void;
  onNavigate: (offset: 1 | -1) => void;
  onToggleSave: (item: NewsItemDto) => void;
}) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isModalOpen) return;
      if (isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "n") {
        e.preventDefault();
        onOpenPaste();
        return;
      }
      if (key === "j" || key === "k") {
        e.preventDefault();
        onNavigate(key === "j" ? 1 : -1);
        return;
      }
      if (key === "s" && selectedItem && busyItemId !== selectedItem.id) {
        e.preventDefault();
        onToggleSave(selectedItem);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busyItemId, isModalOpen, onNavigate, onOpenPaste, onToggleSave, selectedItem]);
}

const WORKER_ICON_TONE: Record<WorkerStatusKey, string> = {
  ok: "text-[var(--status-known)]",
  offline: "text-destructive",
  unconfigured: "text-muted-foreground",
  unknown: "text-muted-foreground",
};

function NewsFeedHeader({
  isInert,
  view,
  counts,
  fallbackCount,
  filteredCount,
  hasActiveFilter,
  q,
  onSelectView,
  onSearchChange,
}: {
  isInert: boolean;
  view: NewsFeedView;
  counts: NewsFeedResponseDto["counts"];
  fallbackCount: number;
  filteredCount: number;
  hasActiveFilter: boolean;
  q: string;
  onSelectView: (view: NewsFeedView) => void;
  onSearchChange: (next: string) => void;
}) {
  const activeTab = TAB_VIEWS.find((tab) => tab.id === view);
  const viewLabel = activeTab?.label ?? EXTRA_VIEW_LABELS[view] ?? view;
  const totalCount = activeTab ? counts[activeTab.countKey] : fallbackCount;
  const countLabel = hasActiveFilter ? `${filteredCount}/${totalCount}` : String(totalCount);
  const ActiveIcon = activeTab?.icon ?? Layers;
  const pillToneClass =
    activeTab?.activeSegmentClass ?? "bg-card text-foreground ring-1 ring-border/80 hover:bg-muted/60";

  return (
    <header
      inert={isInert || undefined}
      aria-hidden={isInert || undefined}
      className="shrink-0 border-b border-border/80 bg-background"
    >
      <h1 className="sr-only">News</h1>
      <div className="flex h-14 items-center gap-2.5 px-4 sm:h-15 sm:px-5">
        <Link
          href="/"
          prefetch={true}
          transitionTypes={NAV_BACK}
          aria-label="Về Crisne"
          title="Về trang chủ Crisne"
          className="inline-flex shrink-0 touch-manipulation items-center rounded-lg py-0.5 transition-opacity duration-150 hover:opacity-85 active:scale-95"
        >
          <NewsLogo />
        </Link>

        {ENABLE_SEARCH_FEATURES && (
          <label className="relative flex h-8 min-w-0 flex-1 items-center rounded-xl border border-border/80 bg-card px-2.5 transition-[border-color,box-shadow] duration-150 focus-within:ring-2 focus-within:ring-ring sm:h-9 sm:max-w-sm">
            <Search
              className="pointer-events-none mr-1.5 size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={q}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Tìm trong News..."
              aria-label="Tìm kiếm bài tin"
              className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none sm:text-sm"
            />
            {q && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => onSearchChange("")}
                aria-label="Xoá từ khoá"
                className="ml-1 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </label>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <ActionMenu
            label={`Đang xem: ${viewLabel} (${countLabel})`}
            align="end"
            triggerClassName={cn(
              "h-9 w-auto gap-1.5 rounded-full px-3 text-xs shadow-2xs",
              pillToneClass
            )}
            icon={
              <span className="inline-flex items-center gap-1.5">
                <ActiveIcon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{viewLabel}</span>
                <span className="tabular-nums opacity-85">{countLabel}</span>
                <ChevronDown className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
              </span>
            }
            items={TAB_VIEWS.map((tab) => ({
              label: tab.label,
              icon: tab.icon,
              iconClassName: tab.iconClass,
              badge: (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {counts[tab.countKey]}
                </span>
              ),
              active: view === tab.id,
              onSelect: () => onSelectView(tab.id),
            }))}
          />
          {ENABLE_DESIGN_SWITCHER && <DesignMenu triggerClassName="size-8 sm:size-9" />}
        </div>
      </div>
    </header>
  );
}

function buildActiveFilterChips({
  origin,
  validReadState,
  validContentType,
  tag,
  sort,
  onClearField,
}: {
  origin: string;
  validReadState: ReadState | undefined;
  validContentType: NewsContentTypeTag | undefined;
  tag: string;
  sort: NewsFeedSort;
  onClearField: (field: "readState" | "origin" | "contentType" | "tag" | "sort") => void;
}): { key: string; label: string; onClear: () => void }[] {
  const chips: { key: string; label: string; onClear: () => void }[] = [];
  if (validReadState === "unread") {
    chips.push({ key: "readState", label: "Chưa đọc", onClear: () => onClearField("readState") });
  }
  if (origin) {
    const label = ORIGIN_OPTIONS.find((item) => item.value === origin)?.label ?? origin;
    chips.push({ key: "origin", label, onClear: () => onClearField("origin") });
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
  }
  return chips;
}

function NewsViewContextStrip({
  view,
  savedCount,
  hasItems,
  onOpenProcess,
}: {
  view: NewsFeedView;
  savedCount: number;
  hasItems: boolean;
  onOpenProcess: () => void;
}) {
  if (view === "saved" && savedCount > 0) {
    return (
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--editorial-accent)]/25 bg-[var(--editorial-accent-soft)] px-4 py-2.5 sm:px-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--editorial-accent)]">
            Hàng đợi cuối tuần · {savedCount} bài
          </p>
          <p className="truncate text-xs text-muted-foreground">
            Gom vào Lesson hoặc nén Lưu trữ
          </p>
        </div>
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
    );
  }
  if (view === "savedArchived" && hasItems) {
    return (
      <div className="shrink-0 border-b border-border/80 bg-muted/40 px-4 py-2 text-xs text-muted-foreground sm:px-5">
        Bản nén Compact · Giữ ý cốt lõi &amp; liên kết Lesson
      </div>
    );
  }
  if (view === "dismissed" && hasItems) {
    return (
      <div className="flex shrink-0 items-center gap-1.5 border-b border-destructive/20 bg-destructive/10 px-4 py-2 text-xs text-destructive sm:px-5">
        <Clock className="size-3.5 shrink-0" aria-hidden="true" />
        <span>Tự động xoá sau 14 ngày · Mở bài bấm Lưu để giữ thẳng sang Đã lưu</span>
      </div>
    );
  }
  return null;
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
        "flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/80 border-l-4 bg-background/70 pl-3 pr-4 py-2 sm:pl-4 sm:pr-5",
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

const RAIL_CAPSULE_CLASS =
  "flex w-full flex-col items-center gap-1 rounded-full border border-border/80 bg-card p-1 shadow-2xs sm:gap-0.5 sm:p-0.5";

const RAIL_SEGMENT_BTN =
  "relative size-9 rounded-full text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:size-8";

const ACTIVE_ACCENT_SEGMENT =
  "bg-[var(--editorial-accent)]/12 text-[var(--editorial-accent)] ring-1 ring-[var(--editorial-accent)]/30 hover:bg-[var(--editorial-accent)]/15 hover:text-[var(--editorial-accent)]";

const WORKER_SEGMENT_TONE: Record<WorkerStatusKey, string> = {
  ok: "bg-[var(--status-known-bg)]/70 text-[var(--status-known)] hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)]",
  offline: "bg-destructive/10 text-destructive ring-1 ring-destructive/25 hover:bg-destructive/15 hover:text-destructive",
  unconfigured: "",
  unknown: "",
};

function NewsLeftSidebar({
  isInert,
  view,
  counts,
  sourcesCount,
  workerStatus,
  isCheckingWorker,
  isFilterOpen,
  isSourcesOpen,
  activeFilterCount,
  onSelectView,
  onOpenPaste,
  onToggleFilterOpen,
  onOpenSources,
  onCheckWorkerHealth,
}: {
  isInert: boolean;
  view: NewsFeedView;
  counts: NewsFeedResponseDto["counts"];
  sourcesCount: number;
  workerStatus: {
    key: WorkerStatusKey;
    label: string;
    shortLabel: string;
    dotClass: string;
  };
  isCheckingWorker: boolean;
  isFilterOpen: boolean;
  isSourcesOpen: boolean;
  activeFilterCount: number;
  onSelectView: (view: NewsFeedView) => void;
  onOpenPaste: () => void;
  onToggleFilterOpen: () => void;
  onOpenSources: () => void;
  onCheckWorkerHealth: () => void;
}) {
  return (
    <aside
      aria-label="Công cụ và trạng thái"
      inert={isInert || undefined}
      aria-hidden={isInert || undefined}
      className="flex w-15 shrink-0 flex-col items-center justify-between gap-2.5 overflow-y-auto no-scrollbar border-r border-border/80 bg-background px-1.5 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:w-13 sm:gap-2 sm:px-1.5 sm:pt-2.5 sm:pb-2.5"
    >
      <div className={RAIL_CAPSULE_CLASS}>
        <Button
          type="button"
          size="icon-sm"
          onClick={onOpenPaste}
          aria-label="Thêm link"
          title="Thêm link"
          className="relative size-9 rounded-full shadow-2xs cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:size-8"
        >
          <Plus className="size-4" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onToggleFilterOpen}
          aria-expanded={isFilterOpen}
          aria-label="Lọc"
          title="Lọc theo nguồn, loại, tag, thứ tự"
          className={cn(
            RAIL_SEGMENT_BTN,
            (isFilterOpen || activeFilterCount > 0) && ACTIVE_ACCENT_SEGMENT
          )}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          {activeFilterCount > 0 && (
            <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-[var(--editorial-accent)]" />
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          onClick={onOpenSources}
          aria-label={`RSS & Cron (${sourcesCount})`}
          title={`Nguồn RSS & Cron (${sourcesCount} đã cấu hình)`}
          className={cn(
            "relative flex h-auto min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-xs text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:min-h-9 sm:py-1",
            isSourcesOpen && ACTIVE_ACCENT_SEGMENT
          )}
        >
          <Rss className="size-4 shrink-0" aria-hidden="true" />
          <span className="text-xs leading-none tabular-nums">{sourcesCount}</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onCheckWorkerHealth}
          aria-label={`Worker ${workerStatus.shortLabel}`}
          title={`${workerStatus.label} · Bấm để kiểm tra lại`}
          className={cn(RAIL_SEGMENT_BTN, WORKER_SEGMENT_TONE[workerStatus.key])}
        >
          {isCheckingWorker ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : (
            <Activity className={cn("size-4", WORKER_ICON_TONE[workerStatus.key])} aria-hidden="true" />
          )}
          <span
            aria-hidden="true"
            className={cn("absolute right-1.5 top-1.5 size-1.5 rounded-full", workerStatus.dotClass)}
          />
        </Button>
      </div>

      <nav aria-label="Chế độ xem" className={RAIL_CAPSULE_CLASS}>
        {TAB_VIEWS.map((tab) => {
          const isActive = view === tab.id;
          const Icon = tab.icon;
          const count = counts[tab.countKey];
          return (
            <Button
              key={tab.id}
              type="button"
              variant="ghost"
              onClick={() => onSelectView(tab.id)}
              aria-label={`${tab.label} ${count}`}
              title={`${tab.label} (${count})`}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex h-auto min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-full px-1 py-2 text-xs transition-colors duration-150 cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:min-h-10 sm:py-1.5",
                isActive
                  ? tab.activeSegmentClass
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="text-xs leading-none tabular-nums">{count}</span>
            </Button>
          );
        })}
      </nav>
    </aside>
  );
}

function NewsFilterBottomSheet({
  open,
  activeFilterCount,
  origin,
  validReadState,
  sort,
  validContentType,
  tag,
  tags,
  onClose,
  onSelectOrigin,
  onToggleUnreadFilter,
  onToggleSort,
  onSelectContentType,
  onSelectTag,
  onClearFilters,
}: {
  open: boolean;
  activeFilterCount: number;
  origin: string;
  validReadState: ReadState | undefined;
  sort: NewsFeedSort;
  validContentType: NewsContentTypeTag | undefined;
  tag: string;
  tags: NewsFeedResponseDto["tags"];
  onClose: () => void;
  onSelectOrigin: (next: "" | NewsOrigin) => void;
  onToggleUnreadFilter: () => void;
  onToggleSort: () => void;
  onSelectContentType: (ct: string) => void;
  onSelectTag: (tag: string) => void;
  onClearFilters: () => void;
}) {
  const [tagLimit, setTagLimit] = useState(TAG_INITIAL_COUNT);
  const visibleTags = useMemo(() => {
    const sliced = tags.slice(0, tagLimit);
    if (tag && !sliced.some((item) => item.tag === tag)) {
      const selected = tags.find((item) => item.tag === tag);
      if (selected) return [selected, ...sliced];
    }
    return sliced;
  }, [tag, tagLimit, tags]);
  const remainingTags = Math.max(0, tags.length - visibleTags.length);

  return (
    <Sheet open={open} onClose={onClose} side="bottom" label="Bộ lọc tin" className="roadmap-theme">
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">Bộ lọc tin</h2>
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium tabular-nums text-[var(--status-learning)]">
              {activeFilterCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {activeFilterCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onClearFilters}
              className="gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" aria-hidden="true" />
              <span>Xoá lọc</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Đóng bộ lọc"
            className="text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Nguồn &amp; Trạng thái</p>
          <div className="flex flex-wrap items-center gap-2 sm:gap-1.5">
            {ORIGIN_OPTIONS.map((opt) => (
              <FilterChipButton
                key={opt.label}
                isSelected={origin === opt.value}
                onClick={() => onSelectOrigin(opt.value)}
              >
                {opt.label}
              </FilterChipButton>
            ))}
            <FilterChipButton
              isSelected={validReadState === "unread"}
              onClick={onToggleUnreadFilter}
            >
              Chưa đọc
            </FilterChipButton>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onToggleSort}
              className="ml-auto gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <ArrowUpDown className="size-3.5" aria-hidden="true" />
              <span>{sort === "curated_first" ? "Ưu tiên tự chọn" : "Mới nhất"}</span>
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Loại nội dung</p>
          <div className="flex flex-wrap gap-2 sm:gap-1.5">
            {NEWS_CONTENT_TYPE_TAGS.map((ct) => (
              <FilterChipButton
                key={ct.tag}
                isSelected={validContentType === ct.tag}
                onClick={() => onSelectContentType(ct.tag)}
              >
                {ct.label}
              </FilterChipButton>
            ))}
          </div>
        </div>

        {tags.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Tags</p>
            <div className="flex flex-wrap gap-2 sm:gap-1.5">
              {visibleTags.map((item) => (
                <FilterChipButton
                  key={item.tag}
                  isSelected={tag === item.tag}
                  onClick={() => onSelectTag(item.tag)}
                >
                  <span>#{item.tag}</span>
                  <span className="tabular-nums opacity-70">{item.count}</span>
                </FilterChipButton>
              ))}
            </div>
            {tags.length > TAG_INITIAL_COUNT && (
              <div className="flex items-center gap-2 pt-0.5">
                {remainingTags > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setTagLimit((n) => n + TAG_STEP_COUNT)}
                    className="gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <ChevronDown className="size-3.5" aria-hidden="true" />
                    <span>Xem thêm ({remainingTags})</span>
                  </Button>
                )}
                {tagLimit > TAG_INITIAL_COUNT && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setTagLimit(TAG_INITIAL_COUNT)}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Thu gọn
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Sheet>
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
  isLoadingMore,
  onSelectItem,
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
  isLoadingMore: boolean;
  onSelectItem: (item: NewsItemDto) => void;
  onOpenExternal: (item: NewsItemDto) => void;
  onLoadMore: () => void;
}) {
  return (
    <>
      {items.map((item) =>
        view === "savedArchived" ? (
          <NewsCompactCard
            key={item.id}
            item={item}
            isSelected={isPanelVisible && selectedItemId === item.id}
            onSelect={onSelectItem}
            onOpenExternal={onOpenExternal}
          />
        ) : (
          <NewsCard
            key={item.id}
            item={item}
            isSelected={isPanelVisible && selectedItemId === item.id}
            isFresh={freshCardIds.has(item.id)}
            justReady={readyCardIds.has(item.id)}
            onSelect={onSelectItem}
          />
        )
      )}
      {hasMore && (
        <div className="flex justify-center border-b border-border py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoadingMore}
            onClick={onLoadMore}
            className="h-9 gap-1.5 px-4 text-xs cursor-pointer"
          >
            {isLoadingMore && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            <span>Tải thêm</span>
          </Button>
        </div>
      )}
    </>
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
  onRetry,
  onResetFilters,
  onOpenPaste,
  onSelectItem,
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
  onRetry: () => void;
  onResetFilters: () => void;
  onOpenPaste: () => void;
  onSelectItem: (item: NewsItemDto) => void;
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
        isLoadingMore={isLoadingMore}
        onSelectItem={onSelectItem}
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
  shortcutItem: NewsItemDto | null
): {
  items: NewsItemDto[];
  initialItemIds?: string[];
  initialStep?: "shortlist" | "synthesize";
} {
  if (!shortcutItem) return { items };
  const isListed = items.some((it) => it.id === shortcutItem.id);
  return {
    items: isListed ? items : [shortcutItem, ...items],
    initialItemIds: [shortcutItem.id],
    initialStep: "synthesize",
  };
}

export function NewsFeedClient({
  initialData,
  initialParams,
  initialItemId,
  initialSources = [],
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
  const [readState, setReadState] = useQueryState(
    "readState",
    parseAsString.withDefault(initialParams.readState ?? "")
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
  const handleCloseFilter = useCallback(() => setIsFilterOpen(false), []);
  const pendingScrollItemIdRef = useRef<string | null>(null);

  const validContentType = useMemo<NewsContentTypeTag | undefined>(() => {
    return NEWS_CONTENT_TYPE_TAGS.some((item) => item.tag === contentType)
      ? (contentType as NewsContentTypeTag)
      : undefined;
  }, [contentType]);

  const validReadState = readState === "unread" || readState === "read" ? readState : undefined;

  const currentQueryParams = useMemo<NewsFeedQueryParams>(
    () => ({
      view,
      origin: parseValidOrigin(origin),
      tag: tag.trim().toLowerCase() || undefined,
      contentType: validContentType,
      readState: validReadState,
      q: q.trim() || undefined,
      sort,
      limit,
    }),
    [view, origin, tag, validContentType, validReadState, q, sort, limit]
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
    },
    [displayData.items, isWide, selectedItem]
  );

  const applyItemUpdate = useCallback(
    async (
      id: string,
      patch: Parameters<typeof newsService.updateNewsItem>[1],
      successMessage?: string,
      { isBackground = false }: { isBackground?: boolean } = {}
    ): Promise<boolean> => {
      // Background updates (auto-read) must not lock the decision buttons
      if (!isBackground) setBusyItemId(id);
      setPinnedReaderItem((current) =>
        current?.id === id ? ({ ...current, ...patch } as NewsItemDto) : current
      );
      try {
        await newsService.updateNewsItem(id, patch);
        await refreshFeed({ invalidateCache: true });
        if (successMessage) toast(successMessage, "success");
        return true;
      } catch (error) {
        toast(
          error instanceof Error ? error.message : "Không thể cập nhật bài tin.",
          "error"
        );
        return false;
      } finally {
        if (!isBackground) setBusyItemId(null);
      }
    },
    [refreshFeed, toast]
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
    },
    [cancelPendingSaveAdvance, isWide]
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
      { targetSaved, advanceOnDone }: { targetSaved: boolean; advanceOnDone: boolean }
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
        await newsService.updateNewsItem(item.id, patch);
      } catch (error) {
        if (saveAdvanceSeqRef.current === seq) {
          saveActionIdRef.current = null;
          setSaveAction(null);
          if (wasSelected && latestFilterKeyRef.current === snapshotKey && latestSelectedIdRef.current === item.id) {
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
      optimisticallyPatchFeed,
      pinnedReaderItem,
      refreshFeed,
      selectedItem,
      toast,
    ]
  );

  /** Double-tap save: shows save burst, persists silently, then advances once confirmed. */
  const handleStaySave = useCallback(
    async (item: NewsItemDto) => {
      if (item.isSaved && item.reviewStatus !== "dismissed") return;
      const patch =
        item.reviewStatus === "dismissed"
          ? { isSaved: true, reviewStatus: "published" as const }
          : { isSaved: true };
      const advanceOnDone =
        view !== "all" && !itemMatchesView({ ...item, ...patch } as NewsItemDto, view);
      await runSaveTransition(item, patch, { targetSaved: true, advanceOnDone });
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
    async (item: NewsItemDto) => {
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
        await newsService.updateNewsItem(item.id, { reviewStatus: "dismissed", isSaved: false });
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
        toast(
          error instanceof Error ? error.message : "Không thể bỏ qua bài tin.",
          "error"
        );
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
      optimisticallyPatchFeed,
      pinnedReaderItem,
      refreshFeed,
      selectedItem,
      toast,
    ]
  );

  const handleUnarchive = useCallback(
    (item: NewsItemDto) => {
      void decide(item, { isArchived: false }, "Đã đưa lại Đã lưu");
    },
    [decide]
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

  const handleOpenPaste = useCallback(() => setIsPasteOpen(true), []);
  // Keyboard shortcuts: 'N' quick paste, 'J'/'K' navigate, 'S' toggle save
  useFeedKeyboardShortcuts({
    isModalOpen: isPasteOpen || isSourcesOpen || isProcessOpen,
    selectedItem,
    busyItemId: busyItemId ?? dismissAction?.id ?? saveAction?.id ?? null,
    onOpenPaste: handleOpenPaste,
    onNavigate: selectByOffset,
    onToggleSave: handleToggleSave,
  });

  const handleUpdateTags = useCallback(
    async (item: NewsItemDto, nextTags: string[]) => {
      await applyItemUpdate(item.id, { tags: nextTags }, "Đã cập nhật tag");
    },
    [applyItemUpdate]
  );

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
      setLimit(DEFAULT_PAGE_LIMIT);
      void setView(nextView);
    },
    [setView]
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
    validContentType ?? "",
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
    setLimit(DEFAULT_PAGE_LIMIT);
    void setOrigin("");
    void setTag("");
    void setContentType("");
    void setReadState("");
    void setSort("latest");
  }, [setContentType, setOrigin, setReadState, setSort, setTag]);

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
    (field: "readState" | "origin" | "contentType" | "tag" | "sort") => {
      setLimit(DEFAULT_PAGE_LIMIT);
      if (field === "readState") void setReadState("");
      else if (field === "origin") void setOrigin("");
      else if (field === "contentType") void setContentType("");
      else if (field === "tag") void setTag("");
      else void setSort("latest");
    },
    [setContentType, setOrigin, setReadState, setSort, setTag]
  );

  const workerStatus = getWorkerStatusMeta(workerHealth);
  const currentTab = TAB_VIEWS.find((tab) => tab.id === view);
  const activeFilterChips = useMemo(
    () =>
      buildActiveFilterChips({
        origin,
        validReadState,
        validContentType,
        tag,
        sort,
        onClearField: clearSingleFilter,
      }),
    [clearSingleFilter, origin, sort, tag, validContentType, validReadState]
  );

  const renderReaderPanel = useCallback(
    (
      item: NewsItemDto,
      animateMount = true,
      options?: {
        onCloseDrawer?: () => void;
        onSwipeDismiss?: (target: NewsItemDto) => void;
      }
    ) => (
      <NewsReaderPanel
        key={item.id}
        animateMount={animateMount}
        onCloseDrawer={options?.onCloseDrawer}
        onDoubleTapSave={(target) => void handleStaySave(target)}
        onSwipeDismiss={options?.onSwipeDismiss}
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
        onUnarchive={handleUnarchive}
        onDismiss={(target) => void handleDismiss(target)}
        onDelete={handleDelete}
        onUpdateTags={handleUpdateTags}
        onOpenExternal={handleOpenExternal}
        onSendToLesson={handleSendToLesson}
        onOpenItem={handleOpenItem}
        onRetry={handleRetry}
      />
    ),
    [
      busyItemId,
      deletingId,
      dismissAction,
      displayData.duplicateTitles,
      enteredItem,
      handleDelete,
      handleDismiss,
      handleOpenExternal,
      handleOpenItem,
      handleRetry,
      handleSendToLesson,
      handleStaySave,
      handleToggleRead,
      handleToggleSave,
      handleUnarchive,
      handleUpdateTags,
      retryingId,
      saveAction,
    ]
  );

  const renderDesktopReader = useCallback(
    (item: NewsItemDto) => renderReaderPanel(item, didSwitchSelection),
    [didSwitchSelection, renderReaderPanel]
  );

  const renderDrawerReader = useCallback(
    (item: NewsItemDto) =>
      renderReaderPanel(item, false, {
        onCloseDrawer: handleCloseNarrowDrawer,
        onSwipeDismiss: (target) => void handleDismiss(target),
      }),
    [handleCloseNarrowDrawer, handleDismiss, renderReaderPanel]
  );

  const nextQueueItem = useMemo(() => {
    if (!selectedItem || selectedItem.reviewStatus === "dismissed") return null;
    return findNeighbourItem(displayData.items, selectedItem.id);
  }, [displayData.items, selectedItem]);

  const preloadedThumbsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!nextQueueItem?.thumbnailUrl || typeof window === "undefined") return;
    const safeUrl = toSafeHttpHref(nextQueueItem.thumbnailUrl);
    if (!safeUrl || preloadedThumbsRef.current.has(safeUrl)) return;
    preloadedThumbsRef.current.add(safeUrl);
    const img = new window.Image();
    img.src = safeUrl;
  }, [nextQueueItem?.thumbnailUrl]);

  const getItemLabel = useCallback((item: NewsItemDto) => item.title, []);

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-x-hidden">
      <SwipeBackNavigator
        href="/"
        enabled={!isNarrowDrawerOpen && !isPasteOpen && !isSourcesOpen && !isFilterOpen && !isProcessOpen}
        label="Về Crisne"
      />
      <NewsFeedHeader
        isInert={isNarrowDrawerOpen}
        view={view}
        counts={displayData.counts}
        fallbackCount={displayData.items.length}
        filteredCount={displayData.items.length}
        hasActiveFilter={activeFilterCount > 0 || Boolean(q.trim())}
        q={q}
        onSelectView={handleSelectView}
        onSearchChange={handleSearchChange}
      />

      <div className="flex min-h-0 flex-1">
        <NewsLeftSidebar
          isInert={isNarrowDrawerOpen}
          view={view}
          counts={displayData.counts}
          sourcesCount={sources.length}
          workerStatus={workerStatus}
          isCheckingWorker={isCheckingWorker}
          isFilterOpen={isFilterOpen}
          isSourcesOpen={isSourcesOpen}
          activeFilterCount={activeFilterCount}
          onSelectView={handleSelectView}
          onOpenPaste={handleOpenPaste}
          onToggleFilterOpen={() => setIsFilterOpen((open) => !open)}
          onOpenSources={handleOpenSources}
          onCheckWorkerHealth={() => void handleCheckWorkerHealth()}
        />

        <section
          aria-label="Danh sách tin"
          inert={isNarrowDrawerOpen || undefined}
          aria-hidden={isNarrowDrawerOpen || undefined}
          className={cn(
            "relative flex w-full min-w-0 flex-1 flex-col bg-card",
            !isFeedEmpty && "border-r border-border/80 xl:w-96 xl:flex-none 2xl:w-[26rem]"
          )}
        >
          {isSwitchingView && !loadError && !isLoadingMore && (
            <div aria-hidden="true" className="news-feed-loading-hairline">
              <div className="news-feed-loading-hairline-bar" />
            </div>
          )}
          <NewsActiveFilterStrip
            chips={activeFilterChips}
            leftBorderClass={currentTab?.leftBorderClass ?? "border-l-[var(--editorial-accent)]"}
          />
          <NewsViewContextStrip
            view={view}
            savedCount={displayData.counts.saved}
            hasItems={displayData.items.length > 0}
            onOpenProcess={handleOpenProcess}
          />
          <div
            ref={listScrollRef}
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overscroll-contain",
              isFeedEmpty && "flex flex-col"
            )}
          >
            {!isTabView && (
              <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 text-sm sm:px-5">
                <span className="font-medium text-foreground">{EXTRA_VIEW_LABELS[view] ?? view}</span>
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

            {activeJobsCount > 0 && view !== "queue" && (
              <div className="shrink-0 px-4 pt-3 sm:px-5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 duration-200">
                <div className="flex items-center gap-2 rounded-lg bg-[var(--status-learning-bg)] px-3 py-2 text-xs text-[var(--status-learning)]">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>{activeJobsCount} link đang được tóm tắt</span>
                  <span className="text-muted-foreground">·</span>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => handleSelectView("queue")}
                    className="h-auto p-0 text-xs font-medium text-current cursor-pointer"
                  >
                    Xem hàng đợi
                  </Button>
                </div>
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
              onRetry={() => void refreshFeed({ showLoading: true })}
              onResetFilters={resetAllFiltersAndSearch}
              onOpenPaste={handleOpenPaste}
              onSelectItem={handleSelectItem}
              onOpenExternal={handleOpenExternal}
              onLoadMore={() => {
                setIsLoadingMore(true);
                setLimit((prev) => Math.min(prev + DEFAULT_PAGE_LIMIT, 300));
              }}
            />
          </div>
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
        {...buildProcessSheetInput(displayData.items, processShortcutItem)}
        onClose={() => {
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

      <NewsFilterBottomSheet
        open={isFilterOpen}
        activeFilterCount={activeFilterCount}
        origin={origin}
        validReadState={validReadState}
        sort={sort}
        validContentType={validContentType}
        tag={tag}
        tags={displayData.tags}
        onClose={handleCloseFilter}
        onSelectOrigin={(val) => {
          setLimit(DEFAULT_PAGE_LIMIT);
          void setOrigin(val);
        }}
        onToggleUnreadFilter={handleToggleUnreadFilter}
        onToggleSort={() => void setSort(sort === "latest" ? "curated_first" : "latest")}
        onSelectContentType={handleSelectContentType}
        onSelectTag={handleSelectTag}
        onClearFilters={clearFilters}
      />
    </div>
  );
}
