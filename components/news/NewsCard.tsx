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
import { pendingAgentLabel } from "./news-agent-status";
import { Button } from "@/components/ui/button";
import { DISMISSED_PURGE_DAYS } from "@/lib/news/purge-constants";
import type { NewsItemDto, NewsPlatform } from "@/lib/news/schemas";
import { dayjs, formatFriendlyTime } from "@/lib/roadmap/date-utils";
import { cn } from "@/lib/utils";
import { isNewsItemDone } from "./NewsDecisionBar";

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

interface CardStatusPill {
  label?: string;
  ariaLabel?: string;
  className: string;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  spin?: boolean;
}

function resolveDismissedCountdownLabel(item: NewsItemDto): string {
  if (item.purgeAfter) {
    const days = Math.ceil((Date.parse(item.purgeAfter) - Date.now()) / 86400000);
    return days <= 0 ? "Sắp xoá" : `${days}d`;
  }
  const anchor = item.dismissedAt ?? item.updatedAt;
  const elapsedDays = Math.max(0, dayjs().diff(dayjs(anchor), "day"));
  const daysLeft = Math.max(0, DISMISSED_PURGE_DAYS - elapsedDays);
  return daysLeft === 0 ? "Sắp xoá" : `${daysLeft}d`;
}

function resolveCardStatusPill(item: NewsItemDto): CardStatusPill | null {
  if (item.ingestStatus === "failed") {
    return {
      ariaLabel: "Lỗi",
      className: "bg-destructive/10 text-destructive",
      icon: CircleAlert,
    };
  }
  if (item.ingestStatus === "queued" || item.ingestStatus === "processing") {
    const label = item.ingestStatus === "processing" ? "Đang tóm tắt" : "Trong hàng đợi";
    return {
      label,
      className: "bg-[var(--status-learning-bg)] text-[var(--status-learning)]",
      icon: Loader2,
      spin: true,
    };
  }
  if (item.ingestStatus === "partial" && item.origin === "cron") {
    const label = pendingAgentLabel(item);
    return { label, ariaLabel: label, className: "bg-muted text-muted-foreground", icon: Clock };
  }
  if (item.ingestStatus === "partial") {
    if (item.extractionError?.includes("[AWAITING_ANALYSIS]")) {
      return {
        label: "Chờ phân tích",
        ariaLabel: "Chờ phân tích video",
        className: "bg-muted text-muted-foreground",
        icon: Clock,
      };
    }
    return {
      ariaLabel: "Thiếu tóm tắt",
      className: "bg-[var(--status-learning-bg)] text-[var(--status-learning)]",
      icon: AlertTriangle,
    };
  }
  if (item.reviewStatus === "dismissed") {
    return {
      label: resolveDismissedCountdownLabel(item),
      ariaLabel: "Đã bỏ qua",
      className: "bg-destructive/10 text-destructive",
      icon: EyeOff,
    };
  }
  if (item.isSaved) {
    return {
      ariaLabel: "Đã lưu",
      className: "bg-[var(--status-known-bg)] text-[var(--status-known)]",
      icon: BookmarkCheck,
    };
  }
  return null;
}

function NewsCardStatusPill({ pill }: { pill: CardStatusPill }) {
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
  const saveLabel = item.isSaved ? "Bỏ lưu" : "Lưu";
  const actionLabel = item.isSaved && item.archivedAt ? "Đưa lại Đã lưu" : saveLabel;

  return (
    <span className="pointer-events-none absolute top-2.5 right-3 z-10 hidden items-center gap-0.5 rounded-full border border-border/80 bg-card/95 p-0.5 opacity-0 shadow-xs backdrop-blur-xs transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 lg:flex [@media(hover:none)]:hidden">
      {onQuickSave && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`${actionLabel} ${titleText}`}
          title={item.isSaved ? `${actionLabel} (S)` : "Lưu nhanh (S)"}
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

function resolveCardSurfaceClass(isUnread: boolean, isDone: boolean): string {
  if (isUnread && !isDone) {
    return "border-[var(--status-target-border)] bg-[var(--status-target-bg)]/55 shadow-xs hover:bg-[var(--status-target-bg)]/85 active:scale-[0.99]";
  }
  if (isUnread) {
    return "border-border bg-card shadow-2xs hover:border-foreground/20 hover:bg-secondary/30 active:scale-[0.99]";
  }
  return "border-border/75 bg-secondary/35 hover:border-border hover:bg-secondary/55 active:scale-[0.99]";
}

function resolveCardTitleToneClass(
  isPending: boolean,
  isUnread: boolean,
  isLowSignal: boolean
): string {
  if (isPending) {
    return "break-all font-mono text-sm font-normal text-muted-foreground";
  }
  const base = "[overflow-wrap:anywhere] font-sans text-sm leading-snug";
  if (isUnread) {
    const dim = isLowSignal ? " opacity-85" : "";
    return `${base} font-semibold text-foreground${dim}`;
  }
  const dim = isLowSignal ? " opacity-75" : "";
  return `${base} font-normal text-muted-foreground${dim}`;
}

function NewsCardHeaderTrailing({
  origin,
  isHighSignal,
  statusPill,
}: {
  origin: NewsItemDto["origin"];
  isHighSignal: boolean;
  statusPill: CardStatusPill | null;
}) {
  const hasBadges = origin === "cron" || isHighSignal || Boolean(statusPill);

  return (
    <span className="mt-0.5 flex shrink-0 items-center gap-1.5">
      {hasBadges && (
        <>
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
          {origin === "cron" && (
            <span
              role="img"
              aria-label="RSS"
              title="Nguồn RSS"
              className="inline-flex shrink-0 items-center text-[var(--editorial-accent)]"
            >
              <Rss className="size-3.5" aria-hidden="true" />
            </span>
          )}
          {statusPill && <NewsCardStatusPill pill={statusPill} />}
        </>
      )}
      <ChevronRight
        className="pointer-events-none hidden size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground lg:block"
        aria-hidden="true"
      />
    </span>
  );
}

function NewsCardMetaRow({
  item,
  isUnread,
  isPending,
  isDone,
  topicBadge,
}: {
  item: NewsItemDto;
  isUnread: boolean;
  isPending: boolean;
  isDone: boolean;
  topicBadge?: NewsCardTopicBadge;
}) {
  const showMutedRow = (!isUnread && !isPending) || isDone;

  return (
    <div
      className={cn(
        "mt-2 flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground",
        showMutedRow && "opacity-85"
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <PlatformIcon platform={item.platform} />
        <span className="truncate">
          {item.domain}
          {item.author ? ` · ${item.author}` : ""}
        </span>
        {topicBadge && (
          <span
            title={`Topic: ${topicBadge.title}`}
            className="hidden max-w-28 truncate rounded-full bg-[var(--editorial-accent-soft)] px-2 py-0.5 text-xs font-medium leading-none text-[var(--editorial-accent)] sm:inline-block"
          >
            #{topicBadge.title}
          </span>
        )}
      </div>

      <span
        className={cn(
          "shrink-0 tabular-nums",
          isUnread && !isDone && "font-medium text-[var(--status-target)]"
        )}
      >
        {formatFriendlyTime(item.createdAt)}
      </span>
    </div>
  );
}

function NewsCardSubtext({
  topicBadge,
  matchedTech,
}: {
  topicBadge?: NewsCardTopicBadge;
  matchedTech?: string | null;
}) {
  if (!topicBadge && !matchedTech) return null;

  return (
    <div
      className={cn(
        "mt-1.5 flex flex-wrap items-center gap-1.5",
        !matchedTech && "sm:hidden"
      )}
    >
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
  );
}

function deriveNewsCardFlags(
  item: NewsItemDto,
  onQuickDismiss?: (item: NewsItemDto) => void
) {
  const isPending = isPendingIngest(item);
  const isUnread = item.readState === "unread" && !isPending;
  const signalLevel = isPending ? null : (item.summaryMeta?.signalLevel ?? null);
  const canDismiss = Boolean(onQuickDismiss) && item.reviewStatus !== "dismissed";
  return {
    isPending,
    isUnread,
    isDone: isNewsItemDone(item),
    signalLevel,
    canDismiss,
  };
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
  const flags = deriveNewsCardFlags(item, onQuickDismiss);
  const statusPill = resolveCardStatusPill(item);
  const formattedTitle = formatNewsTitle(item);
  const showArrivalWash = isFresh || justReady;

  const isInboxUnread = flags.isUnread && !flags.isDone;
  const surfaceClass = resolveCardSurfaceClass(flags.isUnread, flags.isDone);
  const titleToneClass = resolveCardTitleToneClass(
    flags.isPending,
    flags.isUnread,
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
    if (shouldIgnoreCardSurfaceClick(e)) {
      e.preventDefault();
      return;
    }
    handleActivate();
  };

  return (
    <article
      data-news-card-id={item.id}
      data-news-unread={isInboxUnread || undefined}
      data-news-fresh={isFresh || undefined}
      data-news-ready={justReady || undefined}
      onClick={handleArticleClick}
      className={`group relative cursor-pointer overflow-hidden rounded-xl border px-3.5 py-3 [contain:layout_style] [content-visibility:auto] [contain-intrinsic-size:auto_4.75rem] transition-[border-color,background-color,transform] duration-150 ease-out sm:px-4 ${surfaceClass}`}
    >
      {showArrivalWash && (
        <span aria-hidden="true" className="news-card-arrival-wash pointer-events-none absolute inset-0" />
      )}
      {!selectionMode && (
        <NewsCardQuickActions
          item={item}
          titleText={formattedTitle}
          canDismiss={flags.canDismiss}
          onQuickSave={onQuickSave}
          onQuickDismiss={onQuickDismiss}
        />
      )}

      <div className={cn(selectionMode && "flex items-start gap-2.5")}>
        {selectionMode && (
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleSelect?.(item.id)}
            aria-label={`Chọn ${formattedTitle}`}
            className="relative z-10 mt-0.5 size-4 shrink-0 rounded border-input accent-[var(--editorial-accent)] cursor-pointer"
          />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h2 className="min-w-0 flex-1">
              <Button
                type="button"
                variant="link"
                data-card-primary-trigger=""
                onClick={handleActivate}
                aria-current={isSelected || undefined}
                className="static h-auto w-full min-w-0 justify-start whitespace-normal rounded-none border-0 p-0 text-left touch-manipulation decoration-1 underline-offset-4 transition-colors duration-150 hover:no-underline group-hover:underline active:translate-none focus-visible:border-transparent focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring cursor-pointer after:absolute after:inset-0 after:content-[''] pointer-coarse:after:inset-0"
              >
                <span className={`line-clamp-2 w-full text-pretty ${titleToneClass}`}>
                  {formattedTitle}
                </span>
              </Button>
            </h2>
            <NewsCardHeaderTrailing
              origin={item.origin}
              isHighSignal={flags.signalLevel === "high"}
              statusPill={statusPill}
            />
          </div>

          <NewsCardMetaRow
            item={item}
            isUnread={flags.isUnread}
            isPending={flags.isPending}
            isDone={flags.isDone}
            topicBadge={topicBadge}
          />

          <NewsCardSubtext
            topicBadge={topicBadge}
            matchedTech={matchedTech}
          />
        </div>
      </div>
    </article>
  );
});
