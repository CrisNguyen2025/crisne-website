"use client";

import React from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  ChevronRight,
  CircleAlert,
  Clapperboard,
  Clock,
  EyeOff,
  Globe,
  Loader2,
  Rss,
  Share2,
  Youtube,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISMISSED_PURGE_DAYS } from "@/lib/news/purge-constants";
import type { NewsItemDto, NewsPlatform } from "@/lib/news/schemas";
import { dayjs, formatFriendlyTime } from "@/lib/roadmap/date-utils";
import { isNewsItemDone } from "./NewsDecisionBar";

interface NewsCardProps {
  item: NewsItemDto;
  isSelected?: boolean;
  isFresh?: boolean;
  justReady?: boolean;
  selectionMode?: boolean;
  isChecked?: boolean;
  onToggleSelect?: (itemId: string) => void;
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

/** One row of the News list (Option 2): status dot, clean title, semantic status pill & tags. */
export const NewsCard = React.memo(function NewsCard({
  item,
  isSelected = false,
  isFresh = false,
  justReady = false,
  selectionMode = false,
  isChecked = false,
  onToggleSelect,
  onSelect,
}: NewsCardProps) {
  const isPending = isPendingIngest(item);
  const isUnread = item.readState === "unread" && !isPending;
  const isDone = isNewsItemDone(item);
  const statusMeta = resolveCardStatusMeta(item);

  let surfaceClass =
    "border-border/75 bg-secondary/35 hover:border-border hover:bg-secondary/55 active:scale-[0.99]";
  if (isSelected) {
    surfaceClass = "editorial-nav-active border-primary/40 bg-card shadow-2xs";
  } else if (isUnread) {
    surfaceClass =
      "border-border bg-card shadow-2xs hover:border-foreground/20 hover:bg-secondary/30 active:scale-[0.99]";
  }

  let titleToneClass = "[overflow-wrap:anywhere] font-sans text-base leading-snug sm:text-sm";
  if (isPending) {
    titleToneClass = "break-all font-mono text-sm font-normal text-muted-foreground";
  } else if (isUnread || isSelected) {
    titleToneClass = `${titleToneClass} font-semibold text-foreground`;
  } else {
    titleToneClass = `${titleToneClass} font-normal text-muted-foreground`;
  }

  return (
    <article
      data-news-card-id={item.id}
      data-news-fresh={isFresh ? "true" : undefined}
      data-news-ready={justReady ? "true" : undefined}
      className={`group relative cursor-pointer overflow-hidden rounded-2xl border px-4 py-3.5 [contain:layout_style] [content-visibility:auto] [contain-intrinsic-size:auto_6.5rem] transition-[border-color,background-color,transform] duration-150 ease-out sm:py-3 ${surfaceClass}`}
    >
      {(isFresh || justReady) && (
        <span aria-hidden="true" className="news-card-arrival-wash pointer-events-none absolute inset-0" />
      )}
      <div
        className={`flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground ${
          (!isUnread && !isPending) || isDone ? "opacity-85" : ""
        }`}
      >
        {selectionMode && (
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleSelect?.(item.id)}
            aria-label={`Chọn ${formatNewsTitle(item)}`}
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

        {(item.origin === "cron" || isUnread || statusMeta.pill) && (
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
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

      <div className="mt-1.5 flex items-start justify-between gap-2.5">
        <h2 className="min-w-0 flex-1">
          <Button
            type="button"
            variant="link"
            onClick={() => (selectionMode && onToggleSelect ? onToggleSelect(item.id) : onSelect(item))}
            aria-current={isSelected ? "true" : undefined}
            className="static h-auto w-full min-w-0 justify-start whitespace-normal rounded-none border-0 p-0 text-left touch-manipulation decoration-1 underline-offset-4 transition-colors duration-150 hover:no-underline group-hover:underline active:translate-y-0 focus-visible:border-transparent focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring cursor-pointer after:absolute after:inset-0 after:content-[''] pointer-coarse:after:inset-0"
          >
            <span className={`line-clamp-2 w-full ${titleToneClass}`}>
              {formatNewsTitle(item)}
            </span>
          </Button>
        </h2>
        <ChevronRight
          className="mt-1 size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
          aria-hidden="true"
        />
      </div>

      {item.tldr && (
        <p className="mt-1 line-clamp-2 [overflow-wrap:anywhere] text-xs leading-relaxed text-muted-foreground sm:line-clamp-1">
          {item.tldr}
        </p>
      )}
      {!item.tldr && item.extractionError && (
        <p className="mt-1 line-clamp-1 [overflow-wrap:anywhere] text-xs text-muted-foreground">
          {formatNewsExtractionHint(item.extractionError)}
        </p>
      )}
    </article>
  );
});
