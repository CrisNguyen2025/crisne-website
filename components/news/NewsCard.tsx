"use client";

import React from "react";
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  CircleAlert,
  Clapperboard,
  Clock,
  Cpu,
  EyeOff,
  Globe,
  Loader2,
  Rss,
  Share2,
  Sparkles,
  Youtube,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISMISSED_PURGE_DAYS } from "@/lib/news/purge-constants";
import type { NewsItemDto, NewsPlatform } from "@/lib/news/schemas";
import { dayjs, formatFriendlyTime } from "@/lib/roadmap/date-utils";
import { cn } from "@/lib/utils";
import { isNewsItemDone } from "./NewsDecisionBar";
import { useCardSwipeAction } from "./hooks/useCardSwipeAction";

export interface NewsCardTopicBadge {
  slug: string;
  title: string;
}

interface NewsCardProps {
  item: NewsItemDto;
  isSelected?: boolean;
  isFresh?: boolean;
  justReady?: boolean;
  selectionMode?: boolean;
  isChecked?: boolean;
  topicBadge?: NewsCardTopicBadge;
  matchedTech?: string | null;
  onToggleSelect?: (itemId: string) => void;
  onQuickSave?: (item: NewsItemDto) => void;
  onQuickDismiss?: (item: NewsItemDto) => void;
  onSelect: (item: NewsItemDto) => void;
}

const ERROR_HINT_RULES: { match: (text: string) => boolean; message: string }[] = [
  {
    match: (text) => /\[AWAITING_ANALYSIS\]/i.test(text),
    message: "Video chờ phân tích · Mở tin và chọn Phân tích tiếp để đọc sâu",
  },
  {
    match: (text) => /\[LOGIN_WALL\]/i.test(text),
    message: "Facebook yêu cầu đăng nhập · Mở nguồn gốc hoặc chia sẻ kèm nội dung qua /share",
  },
  {
    match: (text) => /unsupported url/i.test(text) && /\/photo\//i.test(text),
    message: "Chưa hỗ trợ link ảnh TikTok (/photo) · Mở nguồn gốc để xem",
  },
  {
    match: (text) => /unsupported url/i.test(text),
    message: "Link chưa hỗ trợ tự trích xuất · Mở nguồn gốc để xem",
  },
  {
    match: (text) => /command '\[|ffmpeg|timed out/i.test(text),
    message: "Hết thời gian trích xuất video · Có thể thử lại",
  },
  {
    match: (text) => /ip address is blocked|http error 403|bị chặn/i.test(text),
    message: "Nguồn chặn bot đọc tự động · Mở nguồn gốc để xem",
  },
];

function formatNewsExtractionHint(rawError: string): string {
  const trimmed = rawError.trim();
  const matched = ERROR_HINT_RULES.find((rule) => rule.match(trimmed));
  if (matched) return matched.message;
  if (/\|\s*(?:Whisper|Vision|Metadata):/i.test(trimmed)) {
    return "Chưa trích xuất đủ nội dung · Có thể thử lại";
  }
  return trimmed.replace(/^(?:Metadata|Whisper|Vision):\s*ERROR:\s*/i, "");
}

export function PlatformIcon({ platform }: { platform: NewsPlatform }) {
  if (platform === "youtube") return <Youtube className="size-3.5 shrink-0" aria-hidden="true" />;
  if (platform === "tiktok") return <Clapperboard className="size-3.5 shrink-0" aria-hidden="true" />;
  if (platform === "facebook") return <Share2 className="size-3.5 shrink-0" aria-hidden="true" />;
  return <Globe className="size-3.5 shrink-0" aria-hidden="true" />;
}

export function isPendingIngest(item: NewsItemDto): boolean {
  return (
    item.ingestStatus === "queued" ||
    item.ingestStatus === "processing" ||
    item.ingestStatus === "failed"
  );
}

const INTERACTIVE_CARD_CHILD_SELECTOR =
  'button, a, input, label, select, textarea, [role="button"]';

export function shouldIgnoreCardSurfaceClick(e: React.MouseEvent<HTMLElement>): boolean {
  const target = e.target as Element | null;
  if (target?.closest?.(INTERACTIVE_CARD_CHILD_SELECTOR)) {
    return true;
  }
  const selection = typeof window !== "undefined" ? window.getSelection() : null;
  return Boolean(
    selection &&
      !selection.isCollapsed &&
      selection.anchorNode &&
      e.currentTarget.contains(selection.anchorNode)
  );
}

/** Pending items have no real title yet, so show the URL without the scheme. */
export function formatNewsTitle(item: NewsItemDto): string {
  return isPendingIngest(item) ? item.title.replace(/^https?:\/\//, "") : item.title;
}

interface CardStatusMeta {
  dotClass: string;
  pill?: {
    label?: string;
    ariaLabel?: string;
    className: string;
    icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
    spin?: boolean;
  };
}

function resolveDismissedCountdownLabel(item: NewsItemDto): string {
  const anchor = item.dismissedAt ?? item.updatedAt;
  const elapsedDays = Math.max(0, dayjs().diff(dayjs(anchor), "day"));
  const daysLeft = Math.max(0, DISMISSED_PURGE_DAYS - elapsedDays);
  return daysLeft === 0 ? "Sắp xoá" : `${daysLeft}d`;
}

function resolveCardStatusMeta(item: NewsItemDto): CardStatusMeta {
  if (item.ingestStatus === "failed") {
    return {
      dotClass: "bg-destructive",
      pill: { label: "Lỗi", className: "bg-destructive/10 text-destructive", icon: CircleAlert },
    };
  }
  if (item.ingestStatus === "queued" || item.ingestStatus === "processing") {
    const label = item.ingestStatus === "processing" ? "Đang tóm tắt" : "Trong hàng đợi";
    return {
      dotClass: "bg-[var(--status-learning)]",
      pill: {
        label,
        className: "bg-[var(--status-learning-bg)] text-[var(--status-learning)]",
        icon: Loader2,
        spin: true,
      },
    };
  }
  if (item.ingestStatus === "partial") {
    if (item.extractionError?.includes("[AWAITING_ANALYSIS]")) {
      return {
        dotClass: "bg-muted-foreground/60",
        pill: {
          label: "Chờ phân tích",
          ariaLabel: "Chờ phân tích video",
          className: "bg-muted text-muted-foreground",
          icon: Clock,
        },
      };
    }
    return {
      dotClass: "bg-[var(--status-learning)]",
      pill: {
        ariaLabel: "Thiếu tóm tắt",
        className: "bg-[var(--status-learning-bg)] text-[var(--status-learning)]",
        icon: AlertTriangle,
      },
    };
  }
  if (item.reviewStatus === "dismissed") {
    return {
      dotClass: "bg-destructive",
      pill: {
        label: resolveDismissedCountdownLabel(item),
        ariaLabel: "Đã bỏ qua",
        className: "bg-destructive/10 text-destructive",
        icon: EyeOff,
      },
    };
  }
  if (item.isSaved) {
    return {
      dotClass: "bg-[var(--status-known)]",
      pill: {
        ariaLabel: "Đã lưu",
        className: "bg-[var(--status-known-bg)] text-[var(--status-known)]",
        icon: BookmarkCheck,
      },
    };
  }
  if (item.readState === "unread") {
    return { dotClass: "bg-[var(--status-target)]" };
  }
  return { dotClass: "bg-border" };
}

function NewsCardStatusPill({ pill }: { pill: NonNullable<CardStatusMeta["pill"]> }) {
  const Icon = pill.icon;
  const accessibleLabel = pill.ariaLabel ?? pill.label;
  const isIconOnly = !pill.label;

  return (
    <span
      role={isIconOnly ? "img" : undefined}
      aria-label={accessibleLabel}
      title={accessibleLabel}
      className={`inline-flex shrink-0 items-center rounded-full text-xs font-semibold leading-none ${
        isIconOnly ? "p-1" : "gap-1 px-2 py-0.5"
      } ${pill.className}`}
    >
      {Icon && (
        <Icon
          className={`size-3 shrink-0 ${pill.spin ? "animate-spin" : ""}`}
          aria-hidden="true"
        />
      )}
      {pill.label && <span>{pill.label}</span>}
    </span>
  );
}

function NewsCardQuickActions({
  item,
  titleText,
  canDismiss,
  onQuickSave,
  onQuickDismiss,
}: {
  item: NewsItemDto;
  titleText: string;
  canDismiss: boolean;
  onQuickSave?: (item: NewsItemDto) => void;
  onQuickDismiss?: (item: NewsItemDto) => void;
}) {
  if (!onQuickSave && (!onQuickDismiss || !canDismiss)) return null;
  const SaveIcon = item.isSaved ? BookmarkCheck : Bookmark;

  return (
    <span className="relative z-10 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:hidden">
      {onQuickSave && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={item.isSaved ? `Bỏ lưu ${titleText}` : `Lưu ${titleText}`}
          title={item.isSaved ? "Bỏ lưu (S)" : "Lưu nhanh (S)"}
          onClick={(e) => {
            e.stopPropagation();
            onQuickSave(item);
          }}
          className={cn(
            "rounded-full cursor-pointer",
            item.isSaved
              ? "text-[var(--status-known)] hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)]"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          <SaveIcon className="size-3.5" aria-hidden="true" />
        </Button>
      )}
      {onQuickDismiss && canDismiss && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Bỏ qua ${titleText}`}
          title="Bỏ qua (X)"
          onClick={(e) => {
            e.stopPropagation();
            onQuickDismiss(item);
          }}
          className="rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
        >
          <EyeOff className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    </span>
  );
}

function resolveCardSurfaceClass(isSelected: boolean, isUnread: boolean): string {
  if (isSelected) {
    return "editorial-nav-active border-primary/40 bg-card shadow-2xs";
  }
  if (isUnread) {
    return "border-border bg-card shadow-2xs hover:border-foreground/20 hover:bg-secondary/30 active:scale-[0.99]";
  }
  return "border-border/75 bg-secondary/35 hover:border-border hover:bg-secondary/55 active:scale-[0.99]";
}

function resolveCardTitleToneClass(
  isPending: boolean,
  isUnread: boolean,
  isSelected: boolean,
  isLowSignal: boolean
): string {
  if (isPending) {
    return "break-all font-mono text-sm font-normal text-muted-foreground";
  }
  const base = "[overflow-wrap:anywhere] font-sans text-base leading-snug sm:text-sm";
  if (isUnread || isSelected) {
    const dim = isLowSignal && !isSelected ? " opacity-85" : "";
    return `${base} font-semibold text-foreground${dim}`;
  }
  const dim = isLowSignal ? " opacity-75" : "";
  return `${base} font-normal text-muted-foreground${dim}`;
}

function NewsCardMetaRow({
  item,
  formattedTitle,
  isUnread,
  isPending,
  isDone,
  isHighSignal,
  selectionMode,
  isChecked,
  topicBadge,
  statusMeta,
  onToggleSelect,
}: {
  item: NewsItemDto;
  formattedTitle: string;
  isUnread: boolean;
  isPending: boolean;
  isDone: boolean;
  isHighSignal: boolean;
  selectionMode: boolean;
  isChecked: boolean;
  topicBadge?: NewsCardTopicBadge;
  statusMeta: CardStatusMeta;
  onToggleSelect?: (itemId: string) => void;
}) {
  const showMutedRow = (!isUnread && !isPending) || isDone;
  const hasTrailingBadges =
    item.origin === "cron" || isHighSignal || isUnread || Boolean(statusMeta.pill);

  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground",
        showMutedRow && "opacity-85"
      )}
    >
      {selectionMode && (
        <input
          type="checkbox"
          checked={isChecked}
          onChange={() => onToggleSelect?.(item.id)}
          aria-label={`Chọn ${formattedTitle}`}
          className="relative z-10 mr-1 size-4 shrink-0 rounded border-input accent-[var(--editorial-accent)] cursor-pointer"
        />
      )}
      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${statusMeta.dotClass}`} />
      <PlatformIcon platform={item.platform} />
      <span className="truncate">
        {item.domain}
        {item.author ? ` · ${item.author}` : ""}
      </span>
      <span className="shrink-0">· {formatFriendlyTime(item.createdAt)}</span>
      {topicBadge && (
        <span
          title={`Topic: ${topicBadge.title}`}
          className="hidden max-w-28 truncate rounded-full bg-[var(--editorial-accent-soft)] px-2 py-0.5 text-xs font-medium leading-none text-[var(--editorial-accent)] sm:inline-block"
        >
          #{topicBadge.title}
        </span>
      )}

      {hasTrailingBadges && (
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {isHighSignal && (
            <span
              aria-label="Tín hiệu cao"
              title="Tín hiệu cao"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--status-known-bg)] px-2 py-0.5 text-xs font-semibold leading-none text-[var(--status-known)]"
            >
              <Sparkles className="size-3 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Tín hiệu cao</span>
            </span>
          )}
          {item.origin === "cron" && (
            <span
              role="img"
              aria-label="RSS"
              title="Nguồn RSS"
              className="inline-flex shrink-0 items-center text-[var(--editorial-accent)]"
            >
              <Rss className="size-3.5" aria-hidden="true" />
            </span>
          )}
          {isUnread && (
            <span
              aria-label="Chưa đọc"
              title="Chưa đọc"
              className="inline-flex shrink-0 items-center rounded-full bg-[var(--status-target-bg)] px-2 py-0.5 text-xs font-semibold leading-none text-[var(--status-target)]"
            >
              Mới
            </span>
          )}
          {statusMeta.pill && <NewsCardStatusPill pill={statusMeta.pill} />}
        </span>
      )}
    </div>
  );
}

function NewsCardSubtext({
  item,
  topicBadge,
  matchedTech,
  dimLowSignal,
}: {
  item: NewsItemDto;
  topicBadge?: NewsCardTopicBadge;
  matchedTech?: string | null;
  dimLowSignal: boolean;
}) {
  return (
    <>
      {(topicBadge || matchedTech) && (
        <div className={cn("mt-1 flex flex-wrap items-center gap-1.5", !matchedTech && "sm:hidden")}>
          {topicBadge && (
            <span className="inline-block max-w-36 truncate rounded-full bg-[var(--editorial-accent-soft)] px-2 py-0.5 text-xs font-medium leading-none text-[var(--editorial-accent)] sm:hidden">
              #{topicBadge.title}
            </span>
          )}
          {matchedTech && (
            <span
              data-testid="news-card-repo-tech-badge"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--editorial-accent-soft)] px-2 py-0.5 text-xs font-medium leading-none text-[var(--editorial-accent)]"
            >
              <Cpu className="size-3 shrink-0" aria-hidden="true" />
              <span>Đang dùng: {matchedTech}</span>
            </span>
          )}
        </div>
      )}
      {item.tldr && (
        <p
          className={cn(
            "mt-1 line-clamp-2 [overflow-wrap:anywhere] text-xs leading-relaxed text-muted-foreground sm:line-clamp-1",
            dimLowSignal && "opacity-75"
          )}
        >
          {item.tldr}
        </p>
      )}
      {!item.tldr && item.extractionError && (
        <p className="mt-1 line-clamp-1 [overflow-wrap:anywhere] text-xs text-muted-foreground">
          {formatNewsExtractionHint(item.extractionError)}
        </p>
      )}
    </>
  );
}

function deriveNewsCardFlags(
  item: NewsItemDto,
  selectionMode: boolean,
  onQuickSave?: (item: NewsItemDto) => void,
  onQuickDismiss?: (item: NewsItemDto) => void
) {
  const isPending = isPendingIngest(item);
  const isUnread = item.readState === "unread" && !isPending;
  const signalLevel = isPending ? null : (item.summaryMeta?.signalLevel ?? null);
  const canDismiss = Boolean(onQuickDismiss) && item.reviewStatus !== "dismissed";
  const canSwipeSave = !selectionMode && Boolean(onQuickSave);
  const canSwipeDismiss = !selectionMode && canDismiss;
  return {
    isPending,
    isUnread,
    isDone: isNewsItemDone(item),
    signalLevel,
    canDismiss,
    canSwipeSave,
    canSwipeDismiss,
    hasSwipe: canSwipeSave || canSwipeDismiss,
  };
}

function NewsCardSwipeShell({
  enabled,
  isSaved,
  leftRailRef,
  rightRailRef,
  children,
}: {
  enabled: boolean;
  isSaved: boolean;
  leftRailRef: React.RefObject<HTMLDivElement | null>;
  rightRailRef: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}) {
  if (!enabled) return <>{children}</>;

  return (
    <div className="relative overflow-hidden rounded-2xl">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-between rounded-2xl px-4 text-xs font-semibold"
      >
        <div
          ref={leftRailRef}
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-known-bg)] px-3 py-1 text-[var(--status-known)] opacity-0"
        >
          <BookmarkCheck className="size-3.5" aria-hidden="true" />
          <span>{isSaved ? "Bỏ lưu" : "Lưu"}</span>
        </div>
        <div
          ref={rightRailRef}
          className="inline-flex items-center gap-1.5 rounded-full bg-destructive/15 px-3 py-1 text-destructive opacity-0"
        >
          <span>Bỏ qua</span>
          <EyeOff className="size-3.5" aria-hidden="true" />
        </div>
      </div>
      {children}
    </div>
  );
}

/** One row of the News list (Option 2): status dot, clean title, semantic status pill & tags. */
export const NewsCard = React.memo(function NewsCard({
  item,
  isSelected = false,
  isFresh = false,
  justReady = false,
  selectionMode = false,
  isChecked = false,
  topicBadge,
  matchedTech,
  onToggleSelect,
  onQuickSave,
  onQuickDismiss,
  onSelect,
}: NewsCardProps) {
  const flags = deriveNewsCardFlags(item, selectionMode, onQuickSave, onQuickDismiss);
  const statusMeta = resolveCardStatusMeta(item);
  const formattedTitle = formatNewsTitle(item);
  const showArrivalWash = isFresh || justReady;

  const { surfaceRef, leftRailRef, rightRailRef, consumeSuppressedClick, swipeHandlers } =
    useCardSwipeAction({
      enabled: flags.hasSwipe,
      canSwipeRight: flags.canSwipeSave,
      canSwipeLeft: flags.canSwipeDismiss,
      onSwipeRight: onQuickSave ? () => onQuickSave(item) : undefined,
      onSwipeLeft: onQuickDismiss ? () => onQuickDismiss(item) : undefined,
    });

  const surfaceClass = resolveCardSurfaceClass(isSelected, flags.isUnread);
  const titleToneClass = resolveCardTitleToneClass(
    flags.isPending,
    flags.isUnread,
    isSelected,
    flags.signalLevel === "low"
  );

  const handleActivate = () => {
    if (selectionMode && onToggleSelect) {
      onToggleSelect(item.id);
      return;
    }
    onSelect(item);
  };

  const handleArticleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (consumeSuppressedClick() || shouldIgnoreCardSurfaceClick(e)) {
      e.preventDefault();
      return;
    }
    handleActivate();
  };

  const handlePrimaryButtonClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (consumeSuppressedClick()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    handleActivate();
  };

  return (
    <NewsCardSwipeShell
      enabled={flags.hasSwipe}
      isSaved={item.isSaved}
      leftRailRef={leftRailRef}
      rightRailRef={rightRailRef}
    >
      <article
        ref={surfaceRef}
        data-news-card-id={item.id}
        data-swipe-card={flags.hasSwipe ? "true" : undefined}
        data-news-fresh={isFresh || undefined}
        data-news-ready={justReady || undefined}
        {...swipeHandlers}
        onClick={handleArticleClick}
        className={`group relative cursor-pointer touch-pan-y overflow-hidden rounded-2xl border px-4 py-3.5 [contain:layout_style] [content-visibility:auto] [contain-intrinsic-size:auto_6.5rem] transition-[border-color,background-color,transform] duration-150 ease-out sm:py-3 ${surfaceClass}`}
      >
        {showArrivalWash && (
          <span aria-hidden="true" className="news-card-arrival-wash pointer-events-none absolute inset-0" />
        )}
        <NewsCardMetaRow
          item={item}
          formattedTitle={formattedTitle}
          isUnread={flags.isUnread}
          isPending={flags.isPending}
          isDone={flags.isDone}
          isHighSignal={flags.signalLevel === "high"}
          selectionMode={selectionMode}
          isChecked={isChecked}
          topicBadge={topicBadge}
          statusMeta={statusMeta}
          onToggleSelect={onToggleSelect}
        />

        <div className="mt-1.5 flex items-start justify-between gap-2">
          <h2 className="min-w-0 flex-1">
            <Button
              type="button"
              variant="link"
              data-card-primary-trigger=""
              onClick={handlePrimaryButtonClick}
              aria-current={isSelected || undefined}
              className="static h-auto w-full min-w-0 justify-start whitespace-normal rounded-none border-0 p-0 text-left touch-manipulation decoration-1 underline-offset-4 transition-colors duration-150 hover:no-underline group-hover:underline active:translate-none focus-visible:border-transparent focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring cursor-pointer after:absolute after:inset-0 after:content-[''] pointer-coarse:after:inset-0"
            >
              <span className={`line-clamp-2 w-full ${titleToneClass}`}>
                {formattedTitle}
              </span>
            </Button>
          </h2>
          {!selectionMode && (
            <NewsCardQuickActions
              item={item}
              titleText={formattedTitle}
              canDismiss={flags.canDismiss}
              onQuickSave={onQuickSave}
              onQuickDismiss={onQuickDismiss}
            />
          )}
          <ChevronRight
            className="pointer-events-none mt-1 size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
            aria-hidden="true"
          />
        </div>

        <NewsCardSubtext
          item={item}
          topicBadge={topicBadge}
          matchedTech={matchedTech}
          dimLowSignal={flags.signalLevel === "low" && !isSelected}
        />
      </article>
    </NewsCardSwipeShell>
  );
});
