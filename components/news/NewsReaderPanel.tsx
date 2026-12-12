"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  BookPlus,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCw,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import { usePullUpNext } from "@/hooks/use-pull-up-next";
import { useTinderSwipe } from "@/hooks/use-tinder-swipe";
import { MOBILE_VIEWPORT_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import {
  MAX_TAKEAWAY_LENGTH,
  type AnalysisPassType,
  type NewsItemAnalysisDto,
  type NewsItemDto,
  type SummarizePreset,
} from "@/lib/news/schemas";
import {
  isThumbFailed,
  isThumbReady,
  markThumbFailed,
  markThumbLoaded,
} from "@/lib/news/thumbnail-cache";
import { dayjs } from "@/lib/roadmap/date-utils";
import { lessonPath } from "@/lib/roadmap/paths";
import { cn, prefersReducedMotion } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PublicationControl } from "@/components/publication/PublicationControl";
import { AskAbotNewsSheet } from "./AskAbotNewsSheet";
import { EmphasisText } from "./EmphasisText";
import { NewsDecisionBar, type NewsDismissStage, type NewsSaveStage } from "./NewsDecisionBar";
import { PlatformIcon, formatNewsTitle, isPendingIngest } from "./NewsCard";

export interface ReaderNavigationMeta {
  currentIndex: number;
  totalCount: number;
}

interface NewsReaderPanelProps {
  item: NewsItemDto;
  sourceName?: string | null;
  duplicateTitle?: string;
  navigationMeta?: ReaderNavigationMeta;
  isUpdating?: boolean;
  isDeleting?: boolean;
  isRetrying?: boolean;
  isDismissing?: boolean;
  saveStage?: NewsSaveStage | null;
  saveTarget?: boolean;
  animateSaveEnter?: boolean;
  dismissStage?: NewsDismissStage | null;
  animateDismissEnter?: boolean;
  onToggleRead: (item: NewsItemDto, nextState: "read" | "unread") => void;
  onToggleSave: (item: NewsItemDto) => void;
  onUnarchive?: (item: NewsItemDto) => void;
  onDismiss: (item: NewsItemDto) => void;
  onDelete: (item: NewsItemDto) => void;
  onUpdateTags: (item: NewsItemDto, tags: string[]) => Promise<void>;
  onUpdateNote?: (item: NewsItemDto, personalNote: string | null) => Promise<void>;
  onUpdateSummary?: (
    item: NewsItemDto,
    patch: { title: string; tldr: string | null; takeaways: string[] }
  ) => Promise<void>;
  onOpenExternal: (item: NewsItemDto) => void;
  /** Opens Process News at the synthesize step for this item (long-press on the save button) */
  onSendToLesson?: (item: NewsItemDto) => void;
  /** Re-queues a failed or partial item; the retry button is hidden when omitted */
  onRetry?: (item: NewsItemDto) => void;
  /** Re-summarizes an extracted item using stored raw text or RSS fallback. */
  onResummarize?: (item: NewsItemDto, preset?: SummarizePreset) => void;
  /** Runs an additive extraction or preset analysis pass without overwriting saved runs. */
  onAnalyzePass?: (
    item: NewsItemDto,
    passType: AnalysisPassType,
    preset?: SummarizePreset
  ) => void;
  /** Pins one stored analysis run as the primary display summary on the item. */
  onActivateAnalysis?: (item: NewsItemDto, analysisId: string) => void;
  /** Opens another item by id in the reader, e.g. the possible duplicate */
  onOpenItem?: (itemId: string) => void;
  /** Skip the mount fade-in when hosted inside MobileNewsDrawer so the slide transition stays crisp */
  animateMount?: boolean;
  /** TikTok-like double tap save inside the article body (stays on the current post). */
  onDoubleTapSave?: (item: NewsItemDto) => void;
  /** Right-to-left horizontal swipe inside the mobile reader to dismiss and advance to next post. */
  onSwipeDismiss?: (item: NewsItemDto) => void;
  /** Pull-up gesture at the bottom of the mobile reader to advance to the next post (TikTok-style). */
  onSwipeNext?: (item: NewsItemDto) => void;
  /** Pull-down gesture at the top of the mobile reader to return to the previous post (TikTok-style). */
  onSwipePrev?: (item: NewsItemDto) => void;
  /** Next item in the queue rendered seamlessly beneath the current post during pull-up slide. */
  nextItem?: NewsItemDto | null;
  /** Source display name for `nextItem` so the incoming TikTok sheet matches pixel-for-pixel. */
  nextItemSourceName?: string | null;
  /** Previous item in the queue rendered seamlessly above the current post during pull-down slide. */
  prevItem?: NewsItemDto | null;
  /** Source display name for `prevItem` so the incoming TikTok sheet matches pixel-for-pixel. */
  prevItemSourceName?: string | null;
  /** Hide the bottom save/delete decision bar (used in mobile gesture-driven drawer). */
  hideDecisionBar?: boolean;
}

const STAGE_LABELS: Record<string, string> = {
  extracting: "Đang trích xuất nội dung",
  whisper: "Đang chuyển giọng nói (Whisper)",
  vision: "Đang đọc hình ảnh (Vision)",
  summarizing: "Đang tóm tắt bằng AI",
};

function resolveWorkingStageText(item: NewsItemDto): string {
  if (item.jobStage && STAGE_LABELS[item.jobStage]) {
    return STAGE_LABELS[item.jobStage];
  }
  return item.ingestStatus === "processing"
    ? "Đang trích xuất và tóm tắt"
    : "Đang chờ trong hàng đợi";
}

const AUTO_READ_DELAY_MS = 3_000;
const SECTION_LABEL =
  "text-xs font-medium uppercase tracking-wide text-muted-foreground";

export function toSafeHttpHref(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

const DOUBLE_TAP_WINDOW_MS = 320;
const DOUBLE_TAP_MAX_DIST_PX = 40;
const INTERACTIVE_TAP_SELECTOR =
  "a, button, input, textarea, select, [role='button'], [contenteditable='true'], [data-no-double-tap]";

function useDoubleTapSave(
  containerRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onTrigger: () => void
) {
  const [burst, setBurst] = useState<{ id: number; x: number; y: number } | null>(null);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const lastBurstAtRef = useRef(0);
  const burstSeqRef = useRef(0);
  const clearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
    };
  }, []);

  const fireBurst = (clientX: number, clientY: number) => {
    if (!enabled) return;
    const now = Date.now();
    if (now - lastBurstAtRef.current < DOUBLE_TAP_WINDOW_MS) return;
    lastBurstAtRef.current = now;
    lastTapRef.current = null;
    window.getSelection()?.removeAllRanges();

    const box = containerRef.current?.getBoundingClientRect();
    const hasCoords = clientX !== 0 || clientY !== 0;
    const rawX = box && hasCoords ? clientX - box.left : (box?.width ?? 320) / 2;
    const rawY = box && hasCoords ? clientY - box.top : (box?.height ?? 480) * 0.42;
    const x = box ? Math.min(Math.max(44, rawX), Math.max(44, box.width - 44)) : rawX;
    const y = box ? Math.min(Math.max(52, rawY), Math.max(52, box.height - 84)) : rawY;

    burstSeqRef.current += 1;
    setBurst({ id: burstSeqRef.current, x, y });
    if (clearTimerRef.current !== null) {
      window.clearTimeout(clearTimerRef.current);
    }
    clearTimerRef.current = window.setTimeout(() => {
      setBurst(null);
      clearTimerRef.current = null;
    }, 780);

    onTrigger();
  };

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!enabled || e.detail === 0) return;
    if (e.target instanceof Element && e.target.closest(INTERACTIVE_TAP_SELECTOR)) return;

    const now = Date.now();
    const prev = lastTapRef.current;
    if (
      prev &&
      now - prev.t <= DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= DOUBLE_TAP_MAX_DIST_PX
    ) {
      fireBurst(e.clientX, e.clientY);
      return;
    }
    lastTapRef.current = { t: now, x: e.clientX, y: e.clientY };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (!enabled || e.detail < 2) return;
    if (e.target instanceof Element && e.target.closest(INTERACTIVE_TAP_SELECTOR)) return;
    // Prevent native double-click word highlight flash before our double-tap handler runs
    e.preventDefault();
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!enabled) return;
    if (e.target instanceof Element && e.target.closest(INTERACTIVE_TAP_SELECTOR)) return;
    window.getSelection()?.removeAllRanges();
    fireBurst(e.clientX, e.clientY);
  };

  return { burst, handleMouseDown, handleClick, handleDoubleClick };
}

function ReaderAdjacentSheetPreview({
  sheetRef,
  side,
  item,
  sourceName,
  navigationMeta,
}: {
  sheetRef: React.RefObject<HTMLDivElement | null>;
  side: "next" | "prev";
  item: NewsItemDto;
  sourceName?: string | null;
  navigationMeta?: ReaderNavigationMeta;
}) {
  const safeCoverUrl = item.thumbnailUrl ? toSafeHttpHref(item.thumbnailUrl) : undefined;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showCover =
    Boolean(safeCoverUrl) &&
    failedUrl !== safeCoverUrl &&
    !isThumbFailed(safeCoverUrl);

  return (
    <div
      ref={sheetRef}
      data-pull-next-sheet={side === "next" ? "true" : undefined}
      data-pull-prev-sheet={side === "prev" ? "true" : undefined}
      data-pull-ready="false"
      aria-hidden="true"
      className={cn(
        "invisible pointer-events-none absolute inset-0 z-20 overflow-hidden bg-card",
        side === "next" ? "border-t border-border/60" : "border-b border-border/60"
      )}
    >
      <div className="mx-auto w-full min-w-0 max-w-2xl px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-7 sm:py-5">
        <ReaderMetaBar
          item={item}
          sourceName={sourceName}
          navigationMeta={navigationMeta}
        />
        <h2
          className={`mt-2.5 [overflow-wrap:anywhere] sm:mt-2 ${
            isPendingIngest(item)
              ? "break-all font-mono text-base text-muted-foreground"
              : "font-sans text-2xl font-semibold leading-snug tracking-tight text-foreground text-balance"
          }`}
        >
          {formatNewsTitle(item)}
        </h2>
        <div className="mt-3 h-8" />
        {showCover && safeCoverUrl && (
          <div className="mt-5 aspect-video max-h-60 w-full overflow-hidden rounded-xl border border-border bg-muted sm:mt-4 sm:max-h-48">
            <Image
              src={safeCoverUrl}
              alt=""
              width={960}
              height={540}
              unoptimized
              loading="eager"
              decoding="async"
              fetchPriority="low"
              referrerPolicy="no-referrer"
              onLoad={(e) => markThumbLoaded(safeCoverUrl, e.currentTarget)}
              onError={() => {
                markThumbFailed(safeCoverUrl);
                setFailedUrl(safeCoverUrl);
              }}
              className="h-full w-full object-cover"
            />
          </div>
        )}
        {item.tldr && (
          <p className="mt-5 [overflow-wrap:anywhere] text-base leading-relaxed text-foreground sm:text-sm">
            {item.tldr}
          </p>
        )}
      </div>
    </div>
  );
}

function ReaderGestureOverlays({
  dismissStampRef,
  nextSheetRef,
  prevSheetRef,
  nextItem,
  nextItemSourceName,
  nextNavigationMeta,
  prevItem,
  prevItemSourceName,
  prevNavigationMeta,
  showFloatingDismissStatus,
  saveBurst,
}: {
  dismissStampRef: React.RefObject<HTMLDivElement | null>;
  nextSheetRef: React.RefObject<HTMLDivElement | null>;
  prevSheetRef: React.RefObject<HTMLDivElement | null>;
  nextItem?: NewsItemDto | null;
  nextItemSourceName?: string | null;
  nextNavigationMeta?: ReaderNavigationMeta;
  prevItem?: NewsItemDto | null;
  prevItemSourceName?: string | null;
  prevNavigationMeta?: ReaderNavigationMeta;
  showFloatingDismissStatus?: boolean;
  saveBurst: { id: number; x: number; y: number } | null;
}) {
  return (
    <>
      <div
        aria-hidden="true"
        className="tinder-card-veil pointer-events-none absolute inset-0 z-10 bg-destructive"
      />
      <div
        aria-hidden="true"
        className="tinder-edge-glow pointer-events-none absolute inset-y-0 left-0 z-10 w-24"
      />
      <div
        ref={dismissStampRef}
        aria-hidden="true"
        className="tinder-center-scrim pointer-events-none absolute inset-0 z-20 flex items-center justify-center opacity-0"
      >
        <div className="relative flex flex-col items-center justify-center gap-2">
          <div className="tinder-dismiss-aura pointer-events-none absolute size-36 rounded-full" />
          <div className="tinder-dismiss-ring pointer-events-none absolute size-20 rounded-full" />
          <span className="tinder-spark tinder-spark-1 pointer-events-none absolute size-2 rounded-full" />
          <span className="tinder-spark tinder-spark-2 pointer-events-none absolute size-2.5 rounded-full" />
          <span className="tinder-spark tinder-spark-3 pointer-events-none absolute size-2 rounded-full" />
          <div className="tinder-fluid-group relative flex items-center gap-2.5">
            <ArrowLeft className="tinder-fluid-arrow size-6 text-destructive" aria-hidden="true" />
            <span className="tinder-fluid-label text-2xl font-semibold tracking-tight">
              Bỏ qua
            </span>
          </div>
          <span className="tinder-hint-idle relative text-xs font-medium text-muted-foreground">
            Kéo sang trái
          </span>
          <span className="tinder-hint-ready relative items-center rounded-full bg-destructive px-2.5 py-0.5 text-xs font-semibold text-primary-foreground shadow-xs">
            Thả để bỏ qua
          </span>
        </div>
      </div>
      {nextItem && (
        <ReaderAdjacentSheetPreview
          sheetRef={nextSheetRef}
          side="next"
          item={nextItem}
          sourceName={nextItemSourceName}
          navigationMeta={nextNavigationMeta}
        />
      )}
      {prevItem && (
        <ReaderAdjacentSheetPreview
          sheetRef={prevSheetRef}
          side="prev"
          item={prevItem}
          sourceName={prevItemSourceName}
          navigationMeta={prevNavigationMeta}
        />
      )}
      {showFloatingDismissStatus && (
        <div className="pointer-events-none absolute inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 flex justify-center">
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-md backdrop-blur-md motion-safe:animate-in motion-safe:fade-in duration-150"
          >
            <Loader2 className="size-3.5 animate-spin text-destructive" aria-hidden="true" />
            <span>Đang bỏ qua...</span>
          </span>
        </div>
      )}
      {saveBurst && (
        <div key={saveBurst.id} aria-hidden="true" className="pointer-events-none">
          <div
            style={{ left: saveBurst.x, top: saveBurst.y }}
            className="absolute z-30 size-20 rounded-full border-2 border-[var(--status-known-border)] bg-[var(--status-known-bg)]/40 animate-tiktok-save-ring"
          />
          <div
            style={{ left: saveBurst.x, top: saveBurst.y }}
            className="absolute z-30 flex flex-col items-center gap-1 animate-tiktok-save-burst"
          >
            <span className="flex size-16 items-center justify-center rounded-full border border-[var(--status-known-border)] bg-[var(--status-known-bg)] text-[var(--status-known)] shadow-lg">
              <BookmarkCheck className="size-8" />
            </span>
            <span className="rounded-full bg-[var(--status-known)] px-2 py-0.5 text-xs font-semibold text-white shadow-sm">
              Đã lưu
            </span>
          </div>
        </div>
      )}
    </>
  );
}

const PRESET_OPTIONS: Array<{
  value: SummarizePreset;
  label: string;
  description: string;
}> = [
  {
    value: "balanced",
    label: "Cân bằng",
    description: "Cơ chế chính, vì sao đáng chú ý & lưu ý",
  },
  {
    value: "deep_technical",
    label: "Đào sâu kỹ thuật",
    description: "Kiến trúc, benchmark, trade-offs & edge cases",
  },
  {
    value: "actionable",
    label: "Thực chiến / Code",
    description: "Cách áp dụng, CLI/API snippet & caveats",
  },
];

const EXTRACTION_PASS_OPTIONS: Array<{
  value: Exclude<AnalysisPassType, "default" | "preset">;
  label: string;
  description: string;
}> = [
  {
    value: "whisper",
    label: "+ Bóc lời nói (Whisper)",
    description: "Chuyển giọng nói video thành chữ & tóm tắt",
  },
  {
    value: "vision",
    label: "+ Đọc Slide / Hình (Vision)",
    description: "Đọc chữ, code, số liệu trên ảnh slide hoặc frame",
  },
  {
    value: "hybrid",
    label: "+ Kết hợp Lời nói & Slide",
    description: "Gộp cả giọng nói và nội dung hiển thị trên màn hình",
  },
];

function normalizeMetaToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/^www\./, "").replace(/^@/, "");
}

function resolveReaderSourceSegments(
  item: NewsItemDto,
  sourceName?: string | null
): string[] {
  const seen = new Set<string>();
  const segments: string[] = [];
  for (const candidate of [sourceName, item.author, item.domain]) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    const key = normalizeMetaToken(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    segments.push(trimmed);
  }
  return segments.length > 0 ? segments : [item.domain];
}

function ReaderMetaBar({
  item,
  sourceName,
  navigationMeta,
}: {
  item: NewsItemDto;
  sourceName?: string | null;
  navigationMeta?: ReaderNavigationMeta;
}) {
  const segments = resolveReaderSourceSegments(item, sourceName);
  const timestamp = item.publishedAt ?? item.createdAt;
  const timestampTitle = item.publishedAt
    ? "Thời gian đăng gốc"
    : "Thời gian lưu vào News";

  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-y-0.5 text-xs text-muted-foreground">
        <span className="mr-1.5 inline-flex shrink-0 items-center">
          <PlatformIcon platform={item.platform} />
        </span>
        {segments.map((segment, idx) => (
          <span
            key={`${idx}-${segment}`}
            className={cn(
              "max-w-full truncate after:mx-1.5 after:text-muted-foreground/50 after:content-['·']",
              idx === 0 && "font-medium text-foreground/85"
            )}
          >
            {segment}
          </span>
        ))}
        <time
          dateTime={timestamp}
          title={timestampTitle}
          className="shrink-0 tabular-nums text-muted-foreground"
        >
          {dayjs(timestamp).format("DD/MM/YYYY HH:mm")}
        </time>
      </div>
      {navigationMeta && navigationMeta.totalCount >= 1 && (
        <span
          aria-label={`Bài ${navigationMeta.currentIndex + 1} trên ${navigationMeta.totalCount}`}
          className="inline-flex shrink-0 items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground"
        >
          {navigationMeta.currentIndex + 1}/{navigationMeta.totalCount}
        </span>
      )}
    </div>
  );
}

function DuplicateAlertBanner({
  item,
  possibleDuplicateOfId,
  duplicateTitle,
  reviewStatus,
  isUpdating,
  isDeleting,
  isDismissing,
  onOpenItem,
  onDismiss,
}: {
  item: NewsItemDto;
  possibleDuplicateOfId: string;
  duplicateTitle?: string;
  reviewStatus: NewsItemDto["reviewStatus"];
  isUpdating: boolean;
  isDeleting: boolean;
  isDismissing: boolean;
  onOpenItem?: (itemId: string) => void;
  onDismiss: (item: NewsItemDto) => void;
}) {
  return (
    <div className="mt-5 flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">
          Bài này có tiêu đề gần giống một bài trong 72h qua
        </p>
        {duplicateTitle && onOpenItem && (
          <Button
            type="button"
            variant="link"
            onClick={() => onOpenItem(possibleDuplicateOfId)}
            className="mt-0.5 block h-auto whitespace-normal p-0 text-left [overflow-wrap:anywhere] text-sm font-normal text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground cursor-pointer"
          >
            {duplicateTitle}
          </Button>
        )}
        {duplicateTitle && !onOpenItem && (
          <p className="mt-0.5 [overflow-wrap:anywhere]">{duplicateTitle}</p>
        )}
        {reviewStatus !== "dismissed" && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isUpdating || isDeleting || isDismissing}
            onClick={() => onDismiss(item)}
            className="mt-2 h-7 gap-1 px-2 text-xs font-medium text-foreground cursor-pointer"
          >
            {isDismissing ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <X className="size-3.5" aria-hidden="true" />
            )}
            {isDismissing ? "Đang bỏ qua..." : "Bỏ qua bài này"}
          </Button>
        )}
      </div>
    </div>
  );
}

function supportsNativeFocusGroup(): boolean {
  return typeof HTMLElement !== "undefined" && "focusGroup" in HTMLElement.prototype;
}

function moveMenuFocus(container: HTMLElement, key: string): boolean {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return false;
  const items = Array.from(
    container.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
  );
  if (items.length === 0) return false;
  const current = items.indexOf(document.activeElement as HTMLElement);
  let nextIndex = 0;
  if (key === "End") {
    nextIndex = items.length - 1;
  } else if (key === "ArrowUp") {
    nextIndex = current <= 0 ? items.length - 1 : current - 1;
  } else if (key === "ArrowDown") {
    nextIndex = current < 0 ? 0 : (current + 1) % items.length;
  }
  items[nextIndex]?.focus({ preventScroll: true });
  return true;
}

function ReaderAnalyzeMenuPanel({
  item,
  itemRole,
  onBack,
  onClose,
  onResummarize,
  onAnalyzePass,
}: {
  item: NewsItemDto;
  itemRole: "menuitem" | undefined;
  onBack: () => void;
  onClose: () => void;
  onResummarize?: (item: NewsItemDto, preset?: SummarizePreset) => void;
  onAnalyzePass?: (
    item: NewsItemDto,
    passType: AnalysisPassType,
    preset?: SummarizePreset
  ) => void;
}) {
  const showExtractionSection =
    Boolean(onAnalyzePass) &&
    (item.platform === "tiktok" ||
      item.platform === "youtube" ||
      item.platform === "facebook");

  return (
    <div>
      <Button
        type="button"
        role={itemRole}
        variant="ghost"
        onClick={onBack}
        className="mb-1 h-auto w-full justify-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
      >
        <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{onAnalyzePass ? "Phân tích tiếp" : "Tóm tắt lại"}</span>
      </Button>
      <hr aria-hidden="true" className="mb-1 border-border/70" />
      {showExtractionSection && onAnalyzePass && (
        <>
          <p className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
            Bóc thêm từ nguồn
          </p>
          {EXTRACTION_PASS_OPTIONS.map((opt) => {
            const alreadyDone = Boolean(
              item.analyses?.some(
                (run) => run.passType === opt.value || run.extractionMethod === opt.value
              )
            );
            return (
              <Button
                key={opt.value}
                type="button"
                role={itemRole}
                variant="ghost"
                onClick={() => {
                  onClose();
                  onAnalyzePass(item, opt.value);
                }}
                className="h-auto w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left cursor-pointer"
              >
                <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold text-foreground">
                  <span>{opt.label}</span>
                  {alreadyDone && (
                    <Check className="size-3.5 shrink-0 text-[var(--status-known)]" aria-hidden="true" />
                  )}
                </span>
                <span className="text-xs font-normal text-muted-foreground whitespace-normal">
                  {opt.description}
                </span>
              </Button>
            );
          })}
          <hr aria-hidden="true" className="my-1 border-border/70" />
        </>
      )}
      {onAnalyzePass && (
        <p className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
          Góc nhìn tóm tắt (giữ bản cũ)
        </p>
      )}
      {PRESET_OPTIONS.map((opt) => {
        const alreadyDone = Boolean(item.analyses?.some((run) => run.preset === opt.value));
        return (
          <Button
            key={opt.value}
            type="button"
            role={itemRole}
            variant="ghost"
            onClick={() => {
              onClose();
              if (onAnalyzePass) {
                onAnalyzePass(item, "preset", opt.value);
              } else {
                onResummarize?.(item, opt.value);
              }
            }}
            className="h-auto w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left cursor-pointer"
          >
            <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold text-foreground">
              <span>{opt.label}</span>
              {alreadyDone && (
                <Check className="size-3.5 shrink-0 text-[var(--status-known)]" aria-hidden="true" />
              )}
            </span>
            <span className="text-xs font-normal text-muted-foreground whitespace-normal">
              {opt.description}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

function ReaderRootOverflowItems({
  item,
  itemRole,
  pubToken,
  canEditSummary,
  isEditingSummary,
  canSendToLesson,
  canAnalyze,
  isActionBusy,
  isRetrying,
  onPubTokenChange,
  onClose,
  onOpenAnalyze,
  onToggleEditSummary,
  onAnalyzePass,
  onSendToLesson,
  onOpenExternal,
}: {
  item: NewsItemDto;
  itemRole: "menuitem" | undefined;
  pubToken: string | null;
  canEditSummary: boolean;
  isEditingSummary: boolean;
  canSendToLesson: boolean;
  canAnalyze: boolean;
  isActionBusy?: boolean;
  isRetrying?: boolean;
  onPubTokenChange: (next: string | null) => void;
  onClose: () => void;
  onOpenAnalyze: () => void;
  onToggleEditSummary: () => void;
  onAnalyzePass?: (
    item: NewsItemDto,
    passType: AnalysisPassType,
    preset?: SummarizePreset
  ) => void;
  onSendToLesson?: (item: NewsItemDto) => void;
  onOpenExternal: (item: NewsItemDto) => void;
}) {
  return (
    <>
      <a
        href={toSafeHttpHref(item.canonicalUrl)}
        target="_blank"
        rel="noopener noreferrer"
        role={itemRole}
        onClick={() => {
          onClose();
          onOpenExternal(item);
        }}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none sm:text-sm"
      >
        <ExternalLink className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="flex-1">Mở nguồn gốc</span>
      </a>
      {canSendToLesson && onSendToLesson && (
        <Button
          type="button"
          role={itemRole}
          variant="ghost"
          disabled={isActionBusy}
          onClick={() => {
            onClose();
            onSendToLesson(item);
          }}
          className="h-auto w-full justify-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--editorial-accent)] hover:bg-[var(--editorial-accent-soft)] hover:text-[var(--editorial-accent)] sm:text-sm cursor-pointer"
        >
          <BookPlus className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Đưa vào Lesson</span>
        </Button>
      )}
      <hr aria-hidden="true" className="my-1 border-border/70" />
      <PublicationControl
        variant="menu"
        itemRole={itemRole}
        endpoint={`/api/news/${encodeURIComponent(item.id)}/publication`}
        initialToken={pubToken}
        onTokenChange={onPubTokenChange}
      />
      {canEditSummary && (
        <Button
          type="button"
          role={itemRole}
          variant="ghost"
          onClick={() => {
            onClose();
            onToggleEditSummary();
          }}
          className="h-auto w-full justify-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground sm:text-sm cursor-pointer"
        >
          <Pencil className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="flex-1">Sửa tóm tắt</span>
          {isEditingSummary && (
            <Check className="size-3.5 shrink-0 text-[var(--editorial-accent)]" aria-hidden="true" />
          )}
        </Button>
      )}
      {canAnalyze && (
        <Button
          type="button"
          role={itemRole}
          variant="ghost"
          disabled={isRetrying}
          aria-label={onAnalyzePass ? "Phân tích tiếp (Tóm tắt lại)" : "Tóm tắt lại"}
          onClick={onOpenAnalyze}
          className="h-auto w-full justify-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground sm:text-sm cursor-pointer"
        >
          <RotateCw
            className={`size-4 shrink-0 text-muted-foreground${isRetrying ? " animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span className="flex-1">{onAnalyzePass ? "Phân tích tiếp" : "Tóm tắt lại"}</span>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      )}
    </>
  );
}

function ReaderOverflowMenu({
  item,
  canEditSummary,
  isEditingSummary,
  canSendToLesson,
  isActionBusy,
  isRetrying,
  onToggleEditSummary,
  onResummarize,
  onAnalyzePass,
  onSendToLesson,
  onOpenExternal,
}: {
  item: NewsItemDto;
  canEditSummary: boolean;
  isEditingSummary: boolean;
  canSendToLesson: boolean;
  isActionBusy?: boolean;
  isRetrying?: boolean;
  onToggleEditSummary: () => void;
  onResummarize?: (item: NewsItemDto, preset?: SummarizePreset) => void;
  onAnalyzePass?: (
    item: NewsItemDto,
    passType: AnalysisPassType,
    preset?: SummarizePreset
  ) => void;
  onSendToLesson?: (item: NewsItemDto) => void;
  onOpenExternal: (item: NewsItemDto) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPage, setMenuPage] = useState<"root" | "analyze">("root");
  const [pubToken, setPubToken] = useState<string | null>(item.publicationToken ?? null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = () => {
    setMenuOpen(false);
    setMenuPage("root");
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menuPage === "analyze") {
        e.stopPropagation();
        setMenuPage("root");
        return;
      }
      closeMenu();
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen, menuPage]);

  const hasFocusGroup = supportsNativeFocusGroup();
  const itemRole = hasFocusGroup ? undefined : ("menuitem" as const);
  const canAnalyze =
    Boolean(onAnalyzePass || onResummarize) &&
    (item.ingestStatus === "ready" || item.ingestStatus === "partial");

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (menuPage === "analyze" && e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      setMenuPage("root");
      return;
    }
    if (!hasFocusGroup && menuRef.current && moveMenuFocus(menuRef.current, e.key)) {
      e.preventDefault();
    }
  };

  return (
    <div ref={wrapRef} className="relative ml-auto shrink-0">
      <Button
        ref={triggerRef}
        type="button"
        variant={menuOpen ? "secondary" : "ghost"}
        size="icon-sm"
        aria-label="Thao tác khác"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="Thao tác khác"
        onClick={() => {
          if (menuOpen) {
            closeMenu();
          } else {
            setMenuPage("root");
            setMenuOpen(true);
          }
        }}
        className="relative size-9 rounded-full text-muted-foreground hover:text-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:size-8 cursor-pointer"
      >
        {isRetrying ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <MoreHorizontal className="size-4" aria-hidden="true" />
        )}
      </Button>

      {menuOpen && (
        <div className="absolute right-0 top-full z-40 mt-1.5 max-h-96 w-72 max-w-[calc(100vw-2rem)] origin-top-right overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in duration-150">
          <div
            ref={menuRef}
            {...({ focusgroup: "menu nomemory" } as React.HTMLAttributes<HTMLDivElement>)}
            role={hasFocusGroup ? undefined : "menu"}
            aria-label={menuPage === "analyze" ? "Chọn kiểu phân tích tiếp" : "Thao tác khác"}
            onKeyDown={handleMenuKeyDown}
          >
            {menuPage === "analyze" ? (
              <ReaderAnalyzeMenuPanel
                item={item}
                itemRole={itemRole}
                onBack={() => setMenuPage("root")}
                onClose={closeMenu}
                onResummarize={onResummarize}
                onAnalyzePass={onAnalyzePass}
              />
            ) : (
              <ReaderRootOverflowItems
                item={item}
                itemRole={itemRole}
                pubToken={pubToken}
                canEditSummary={canEditSummary}
                isEditingSummary={isEditingSummary}
                canSendToLesson={canSendToLesson}
                canAnalyze={canAnalyze}
                isActionBusy={isActionBusy}
                isRetrying={isRetrying}
                onPubTokenChange={setPubToken}
                onClose={closeMenu}
                onOpenAnalyze={() => setMenuPage("analyze")}
                onToggleEditSummary={onToggleEditSummary}
                onAnalyzePass={onAnalyzePass}
                onSendToLesson={onSendToLesson}
                onOpenExternal={onOpenExternal}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ReaderActionToolbar({
  item,
  canEditSummary,
  isEditingSummary,
  isActionBusy,
  isRetrying,
  onToggleEditSummary,
  onResummarize,
  onAnalyzePass,
  onOpenAskAbot,
  onSendToLesson,
  onOpenExternal,
}: {
  item: NewsItemDto;
  canEditSummary: boolean;
  isEditingSummary: boolean;
  isActionBusy?: boolean;
  isRetrying?: boolean;
  onToggleEditSummary: () => void;
  onResummarize?: (item: NewsItemDto, preset?: SummarizePreset) => void;
  onAnalyzePass?: (
    item: NewsItemDto,
    passType: AnalysisPassType,
    preset?: SummarizePreset
  ) => void;
  onOpenAskAbot: () => void;
  onSendToLesson?: (item: NewsItemDto) => void;
  onOpenExternal: (item: NewsItemDto) => void;
}) {
  const linkedLesson = item.archivedAt ? item.linkedLessons?.[0] : undefined;
  const canAskCbot = item.ingestStatus === "ready" || item.ingestStatus === "partial";
  const canSendToLesson =
    Boolean(onSendToLesson) &&
    item.isSaved &&
    item.reviewStatus !== "dismissed" &&
    item.ingestStatus === "ready" &&
    item.archivedAt === null;

  return (
    <div className="mt-4 flex items-center justify-between gap-2 border-b border-border pb-3.5 sm:mt-3 sm:pb-3">
      <div className="flex min-w-0 items-center gap-1.5">
        {canAskCbot && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onOpenAskAbot}
            className="h-9 shrink-0 gap-1.5 rounded-full bg-[var(--editorial-accent-soft)] px-3.5 text-xs font-medium text-[var(--editorial-accent)] hover:bg-[var(--editorial-accent-soft)] hover:text-[var(--editorial-accent)] hover:opacity-85 sm:h-8 sm:text-sm cursor-pointer"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>Hỏi Cbot</span>
          </Button>
        )}
        {linkedLesson && (
          <Link
            href={lessonPath(linkedLesson.roadmapSlug, linkedLesson.lessonSlug)}
            className="inline-flex h-9 min-w-0 items-center gap-1 rounded-full bg-muted px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent sm:h-8"
          >
            <ArrowRight className="size-3.5 shrink-0 text-[var(--editorial-accent)]" aria-hidden="true" />
            <span className="truncate">{linkedLesson.title}</span>
          </Link>
        )}
      </div>

      <ReaderOverflowMenu
        key={item.id}
        item={item}
        canEditSummary={canEditSummary}
        isEditingSummary={isEditingSummary}
        canSendToLesson={canSendToLesson}
        isActionBusy={isActionBusy}
        isRetrying={isRetrying}
        onToggleEditSummary={onToggleEditSummary}
        onResummarize={onResummarize}
        onAnalyzePass={onAnalyzePass}
        onSendToLesson={onSendToLesson}
        onOpenExternal={onOpenExternal}
      />
    </div>
  );
}

function ReaderProgressHairline({ variant }: { variant: "save" | "dismiss" | null }) {
  if (!variant) return null;
  const prefix = variant === "save" ? "news-save-hairline" : "news-dismiss-hairline";
  return (
    <div aria-hidden="true" className={prefix}>
      <div className={`${prefix}-bar`} />
    </div>
  );
}

function ReaderCodeSnippetCard({
  label,
  language,
  code,
}: {
  label?: string | null;
  language?: string | null;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-muted/40">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
        <span className="truncate font-medium text-foreground">
          {label || language || "Snippet"}
          {label && language ? ` · ${language}` : ""}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => void handleCopy()}
          aria-label={copied ? "Đã sao chép lệnh" : "Sao chép lệnh"}
          className="h-6 gap-1 px-2 text-xs cursor-pointer"
        >
          {copied ? <Check className="size-3" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />}
          <span>{copied ? "Đã chép" : "Chép"}</span>
        </Button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function ReaderAnalysisTabs({
  analyses,
  selectedId,
  isBusy,
  onSelect,
  onActivate,
}: {
  analyses: NewsItemAnalysisDto[];
  selectedId: string;
  isBusy: boolean;
  onSelect: (id: string) => void;
  onActivate?: (id: string) => void;
}) {
  if (analyses.length <= 1) return null;
  const selected = analyses.find((a) => a.id === selectedId) ?? analyses[0];
  const canPinActive =
    Boolean(onActivate) && !selected.isActive && !selected.id.startsWith("legacy:");

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 p-1.5">
      <div
        role="tablist"
        aria-label="Các phiên bản tóm tắt"
        className="flex flex-wrap items-center gap-1"
      >
        {analyses.map((run) => {
          const isSelected = run.id === selected.id;
          return (
            <Button
              key={run.id}
              type="button"
              role="tab"
              size="xs"
              variant={isSelected ? "secondary" : "ghost"}
              aria-selected={isSelected}
              onClick={() => onSelect(run.id)}
              className="h-7 gap-1.5 rounded-lg px-2.5 text-xs cursor-pointer"
            >
              <span>{run.label}</span>
              {run.isActive && (
                <span className="rounded bg-[var(--status-known-bg)] px-1 py-0.5 text-xs font-medium text-[var(--status-known)]">
                  Chính
                </span>
              )}
            </Button>
          );
        })}
      </div>
      {canPinActive && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={isBusy}
          onClick={() => onActivate?.(selected.id)}
          className="h-7 px-2.5 text-xs cursor-pointer"
        >
          Đặt làm bản chính
        </Button>
      )}
    </div>
  );
}

function resolveThumbClassName(skipThumbFade: boolean, thumbLoaded: boolean): string {
  if (skipThumbFade) return "h-full w-full object-cover";
  const opacityClass = thumbLoaded ? "opacity-100" : "opacity-0";
  return `h-full w-full object-cover transition-opacity duration-200 ${opacityClass}`;
}

function ReaderArticleBody({
  item,
  safeThumbnailUrl,
  thumbFailed,
  thumbLoaded,
  skipThumbFade,
  possibleDuplicateOfId,
  duplicateTitle,
  reviewStatus,
  isUpdating,
  isDeleting,
  isDismissing,
  isRetrying,
  isWorking,
  canRetry,
  onThumbLoad,
  onThumbError,
  onOpenItem,
  onDismiss,
  onRetry,
  onAnalyzePass,
}: {
  item: NewsItemDto;
  safeThumbnailUrl?: string;
  thumbFailed: boolean;
  thumbLoaded: boolean;
  skipThumbFade: boolean;
  possibleDuplicateOfId: string | null;
  duplicateTitle?: string;
  reviewStatus: NewsItemDto["reviewStatus"];
  isUpdating: boolean;
  isDeleting: boolean;
  isDismissing: boolean;
  isRetrying: boolean;
  isWorking: boolean;
  canRetry: boolean;
  onThumbLoad: (img: HTMLImageElement) => void;
  onThumbError: () => void;
  onOpenItem?: (itemId: string) => void;
  onDismiss: (item: NewsItemDto) => void;
  onRetry?: (item: NewsItemDto) => void;
  onAnalyzePass?: (item: NewsItemDto, passType: AnalysisPassType) => void;
}) {
  const summaryMeta = item.summaryMeta;
  const thumbClassName = resolveThumbClassName(skipThumbFade, thumbLoaded);
  return (
    <div className="news-article-body-blocks min-w-0">
      {safeThumbnailUrl && !thumbFailed && (
        <div className="mt-5 aspect-video max-h-60 w-full overflow-hidden rounded-xl border border-border bg-muted sm:mt-4 sm:max-h-48">
          <Image
            src={safeThumbnailUrl}
            alt={item.title}
            width={960}
            height={540}
            unoptimized
            loading="eager"
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onLoad={(e) => onThumbLoad(e.currentTarget)}
            onError={onThumbError}
            className={thumbClassName}
          />
        </div>
      )}
      {possibleDuplicateOfId && (
        <DuplicateAlertBanner
          item={item}
          possibleDuplicateOfId={possibleDuplicateOfId}
          duplicateTitle={duplicateTitle}
          reviewStatus={reviewStatus}
          isUpdating={isUpdating}
          isDeleting={isDeleting}
          isDismissing={isDismissing}
          onOpenItem={onOpenItem}
          onDismiss={onDismiss}
        />
      )}

      {item.extractionError && item.extractionError.includes("[AWAITING_ANALYSIS]") ? (
        <div className="mt-5 space-y-2.5 rounded-xl border border-border bg-muted/40 px-3.5 py-3 text-sm text-foreground">
          <p className="font-medium">
            Video từ nguồn tự động đang ở chế độ tiết kiệm AI token (chưa bóc âm thanh/hình ảnh).
          </p>
          {onAnalyzePass && (
            <div className="flex flex-wrap gap-1.5">
              {EXTRACTION_PASS_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isRetrying || isDeleting}
                  onClick={() => onAnalyzePass(item, opt.value)}
                  className="h-8 text-xs cursor-pointer"
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          )}
        </div>
      ) : (
        item.extractionError && (
          <div className="mt-5 [overflow-wrap:anywhere] rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
            {item.extractionError}
            {canRetry && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 flex"
                disabled={isRetrying || isDeleting}
                onClick={() => onRetry?.(item)}
              >
                <RotateCw className={isRetrying ? "animate-spin" : undefined} />
                {isRetrying ? "Đang gửi lại" : "Thử lại"}
              </Button>
            )}
          </div>
        )
      )}

      {isWorking && (
        <div className="mt-5 flex items-center gap-2 rounded-lg bg-[var(--status-learning-bg)] px-3 py-2.5 text-sm text-[var(--status-learning)]">
          <Loader2 className="size-4 shrink-0 animate-spin" />
          {resolveWorkingStageText(item)}
        </div>
      )}

      {(item.compactSummary || item.tldr) && (
        <section
          aria-label="Tóm tắt chính"
          className="mt-6 border-l-2 border-[var(--editorial-accent)] pl-4 sm:mt-4"
        >
          <p className="[overflow-wrap:anywhere] text-base leading-relaxed text-foreground sm:text-sm">
            {item.archivedAt ? (item.compactSummary || item.tldr) : item.tldr}
          </p>
        </section>
      )}

      {summaryMeta?.whyItMatters && (
        <section className="mt-5 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 sm:mt-4">
          <h2 className={SECTION_LABEL}>Vì sao đáng chú ý</h2>
          <p className="mt-1 [overflow-wrap:anywhere] text-sm leading-relaxed text-foreground">
            {summaryMeta.whyItMatters}
          </p>
        </section>
      )}

      {item.takeaways.length > 0 && (
        <section className="mt-7 sm:mt-5">
          <h2 className={SECTION_LABEL}>Ý chính</h2>
          <ul className="mt-2.5 list-disc space-y-2.5 pl-5 text-base leading-relaxed text-foreground [overflow-wrap:anywhere] sm:mt-2 sm:space-y-2 sm:text-sm">
            {item.takeaways.map((point, index) => (
              <li key={index}>
                <EmphasisText text={point} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {summaryMeta && summaryMeta.caveats.length > 0 && (
        <section className="mt-6 rounded-xl border border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] px-3.5 py-3 sm:mt-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--status-learning)]">
            Lưu ý & Hạn chế
          </h2>
          <ul className="mt-1.5 list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">
            {summaryMeta.caveats.map((caveat, index) => (
              <li key={index}>{caveat}</li>
            ))}
          </ul>
        </section>
      )}

      {summaryMeta && summaryMeta.codeOrCommands.length > 0 && (
        <section className="mt-6 space-y-2.5 sm:mt-5">
          <h2 className={SECTION_LABEL}>Lệnh & Code chính</h2>
          <div className="space-y-2">
            {summaryMeta.codeOrCommands.map((snippet, index) => (
              <ReaderCodeSnippetCard
                key={`${snippet.label ?? "cmd"}-${index}`}
                label={snippet.label}
                language={snippet.language}
                code={snippet.code}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ReaderSummaryEditor({
  item,
  isBusy,
  onSave,
  onCancel,
}: {
  item: NewsItemDto;
  isBusy: boolean;
  onSave: (patch: { title: string; tldr: string | null; takeaways: string[] }) => Promise<void>;
  onCancel: () => void;
}) {
  const [titleDraft, setTitleDraft] = useState(item.title);
  const [tldrDraft, setTldrDraft] = useState(item.tldr ?? "");
  const [takeawaysDraft, setTakeawaysDraft] = useState(item.takeaways.join("\n"));
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = titleDraft.trim();
    const cleanTldr = tldrDraft.trim();
    const cleanTakeaways = takeawaysDraft
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length >= 5)
      .slice(0, 20);

    if (cleanTitle.length < 3 || cleanTitle.length > 180) {
      setError("Tiêu đề cần từ 3 đến 180 ký tự.");
      return;
    }
    if (cleanTldr && (cleanTldr.length < 10 || cleanTldr.length > 400)) {
      setError("TL;DR cần từ 10 đến 400 ký tự (hoặc để trống).");
      return;
    }
    if (cleanTakeaways.length === 0 || cleanTakeaways.some((t) => t.length > MAX_TAKEAWAY_LENGTH)) {
      setError(`Cần ít nhất 1 ý chính (5–${MAX_TAKEAWAY_LENGTH} ký tự mỗi dòng).`);
      return;
    }
    setError(null);
    await onSave({
      title: cleanTitle,
      tldr: cleanTldr ? cleanTldr : null,
      takeaways: cleanTakeaways,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-5 space-y-3 rounded-xl border border-border bg-muted/30 p-3.5"
    >
      <div className="space-y-1">
        <label htmlFor={`edit-title-${item.id}`} className={SECTION_LABEL}>
          Tiêu đề
        </label>
        <input
          id={`edit-title-${item.id}`}
          type="text"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          maxLength={180}
          disabled={isBusy}
          className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>
      <div className="space-y-1">
        <label htmlFor={`edit-tldr-${item.id}`} className={SECTION_LABEL}>
          TL;DR
        </label>
        <textarea
          id={`edit-tldr-${item.id}`}
          rows={2}
          value={tldrDraft}
          onChange={(e) => setTldrDraft(e.target.value)}
          maxLength={400}
          disabled={isBusy}
          className="w-full resize-none rounded-lg border border-input bg-card px-2.5 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>
      <div className="space-y-1">
        <label htmlFor={`edit-takeaways-${item.id}`} className={SECTION_LABEL}>
          Ý chính (mỗi dòng 1 ý)
        </label>
        <textarea
          id={`edit-takeaways-${item.id}`}
          rows={5}
          value={takeawaysDraft}
          onChange={(e) => setTakeawaysDraft(e.target.value)}
          disabled={isBusy}
          className="w-full rounded-lg border border-input bg-card px-2.5 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={isBusy} onClick={onCancel}>
          Huỷ
        </Button>
        <Button type="submit" size="sm" disabled={isBusy} className="gap-1.5">
          {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          <span>Lưu tóm tắt</span>
        </Button>
      </div>
    </form>
  );
}

function ReaderPersonalNote({
  item,
  isActionBusy,
  readOnly = false,
  onUpdateNote,
}: {
  item: NewsItemDto;
  isActionBusy: boolean;
  readOnly?: boolean;
  onUpdateNote: (item: NewsItemDto, personalNote: string | null) => Promise<void>;
}) {
  const [noteDraft, setNoteDraft] = useState(item.personalNote ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const normalizedCurrent = (item.personalNote ?? "").trim();
  const normalizedDraft = noteDraft.trim();
  const isDirty = normalizedDraft !== normalizedCurrent;

  if (readOnly) {
    if (!normalizedCurrent) return null;
    return (
      <section className="mt-6 border-t border-border pt-5 sm:mt-5 sm:pt-4">
        <div className="flex items-center gap-1.5">
          <StickyNote className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <h2 className={SECTION_LABEL}>Ghi chú cá nhân</h2>
        </div>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
          {normalizedCurrent}
        </p>
      </section>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirty || isSaving || isActionBusy) return;
    setIsSaving(true);
    try {
      await onUpdateNote(item, normalizedDraft ? normalizedDraft : null);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="mt-6 border-t border-border pt-5 sm:mt-5 sm:pt-4">
      <div className="flex items-center gap-1.5">
        <StickyNote className="size-3.5 text-muted-foreground" aria-hidden="true" />
        <label htmlFor={`note-${item.id}`} className={SECTION_LABEL}>
          Ghi chú cá nhân
        </label>
      </div>
      <form onSubmit={handleSubmit} className="mt-2 space-y-2">
        <textarea
          id={`note-${item.id}`}
          rows={2}
          maxLength={4000}
          disabled={isActionBusy || isSaving}
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          placeholder="Ghi chú nhanh, liên hệ dự án hoặc ý tưởng cần nhớ..."
          className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
        />
        {isDirty && (
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={isSaving}
              onClick={() => setNoteDraft(item.personalNote ?? "")}
            >
              Huỷ
            </Button>
            <Button
              type="submit"
              size="xs"
              disabled={isActionBusy || isSaving}
              className="gap-1 cursor-pointer"
            >
              {isSaving ? (
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="size-3" aria-hidden="true" />
              )}
              <span>Lưu ghi chú</span>
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}

function ReaderTagsAside({
  item,
  isActionBusy,
  readOnly = false,
  onUpdateTags,
}: {
  item: NewsItemDto;
  isActionBusy: boolean;
  readOnly?: boolean;
  onUpdateTags: (item: NewsItemDto, tags: string[]) => Promise<void>;
}) {
  const [tagInput, setTagInput] = useState("");

  if (readOnly) {
    if (item.tags.length === 0) return null;
    return (
      <aside aria-label="Tag" className="mt-6 border-t border-border pb-4 pt-5 sm:mt-5 sm:pb-2 sm:pt-4">
        <section>
          <h2 className={SECTION_LABEL}>Tag</h2>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {item.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs text-foreground"
              >
                #{tag}
              </span>
            ))}
          </div>
        </section>
      </aside>
    );
  }

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagInput.trim().toLowerCase().slice(0, 32);
    if (!cleaned) return;
    if (item.tags.includes(cleaned) || item.tags.length >= 8) {
      setTagInput("");
      return;
    }
    await onUpdateTags(item, [...item.tags, cleaned]);
    setTagInput("");
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    await onUpdateTags(
      item,
      item.tags.filter((tag) => tag !== tagToRemove)
    );
  };

  return (
    <aside aria-label="Tag" className="mt-7 border-t border-border pb-4 pt-5 sm:mt-5 sm:pb-2 sm:pt-4">
      <section>
        <h2 className={SECTION_LABEL}>Tag</h2>
        {item.tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {item.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs transition-colors duration-150"
              >
                #{tag}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={isActionBusy}
                  onClick={() => void handleRemoveTag(tag)}
                  aria-label={`Xoá tag ${tag}`}
                  className="-mr-0.5 size-4 rounded text-muted-foreground hover:bg-background/70 hover:text-foreground cursor-pointer"
                >
                  <X className="size-3" />
                </Button>
              </span>
            ))}
          </div>
        )}
        <form onSubmit={handleAddTag} className="mt-2.5 flex items-center gap-2">
          <input
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder="Thêm tag (vd: ai, nextjs)..."
            maxLength={32}
            disabled={isActionBusy}
            className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 text-base text-foreground placeholder:text-muted-foreground transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-ring sm:h-8 sm:px-2.5 sm:text-sm"
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={isActionBusy || !tagInput.trim() || item.tags.length >= 8}
            className="h-10 gap-1 px-3 text-sm font-medium text-foreground sm:h-8 sm:px-2.5 sm:text-xs cursor-pointer"
          >
            <Plus className="size-3.5" />
            Thêm
          </Button>
        </form>
      </section>
    </aside>
  );
}

const PROCESSING_STATUS_DELAY_MS = 180;

function useDelayedDismissStatus(isPending: boolean, immediate: boolean): boolean {
  const [delayElapsed, setDelayElapsed] = useState(false);

  if ((!isPending || immediate) && delayElapsed) {
    setDelayElapsed(false);
  }

  useEffect(() => {
    if (!isPending || immediate) return;
    const delayMs = prefersReducedMotion() ? 0 : PROCESSING_STATUS_DELAY_MS;
    const timer = window.setTimeout(() => {
      setDelayElapsed(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [isPending, immediate]);

  return isPending && (immediate || delayElapsed);
}

function resolveHairlineVariant(
  saveStage: NewsSaveStage | null,
  effectiveDismissStage: NewsDismissStage | null
): "save" | "dismiss" | null {
  if (saveStage === "saving") return "save";
  if (effectiveDismissStage === "dismissing") return "dismiss";
  return null;
}

function resolveDisplayedItem(
  item: NewsItemDto,
  selectedAnalysisId: string
): NewsItemDto {
  const viewedAnalysis = item.analyses?.find((a) => a.id === selectedAnalysisId) ?? null;
  if (!viewedAnalysis) return item;
  return {
    ...item,
    title: viewedAnalysis.title,
    tldr: viewedAnalysis.tldr,
    takeaways: viewedAnalysis.takeaways,
    summaryMeta: viewedAnalysis.summaryMeta,
    extractionMethod: viewedAnalysis.extractionMethod,
  };
}

function resolveReaderPanelFlags({
  item,
  saveStage,
  dismissStage,
  isUpdating,
  isDeleting,
  isDismissing,
  hasSavedTransition,
  shouldFadeMount,
  hasSwipeDismiss,
  hasSwipeNext,
  hasNextItem,
  hasSwipePrev,
  hasPrevItem,
  isEditingSummary,
  isAskAbotOpen,
  hasUpdateSummary,
  hasRetry,
}: {
  item: NewsItemDto;
  saveStage: NewsSaveStage | null;
  dismissStage: NewsDismissStage | null;
  isUpdating: boolean;
  isDeleting: boolean;
  isDismissing: boolean;
  hasSavedTransition: boolean;
  shouldFadeMount: boolean;
  hasSwipeDismiss: boolean;
  hasSwipeNext: boolean;
  hasNextItem: boolean;
  hasSwipePrev: boolean;
  hasPrevItem: boolean;
  isEditingSummary: boolean;
  isAskAbotOpen: boolean;
  hasUpdateSummary: boolean;
  hasRetry: boolean;
}) {
  const isDismissed = item.reviewStatus === "dismissed";
  const isSavedActive = item.isSaved && !isDismissed;
  const effectiveDismissStage = dismissStage ?? (isDismissing ? "dismissing" : null);
  const isDismissInFlight = isDismissing || Boolean(effectiveDismissStage);
  const isActionBusy =
    isUpdating || isDeleting || isDismissInFlight || Boolean(saveStage);
  const canVerticalPage = !isEditingSummary && !isAskAbotOpen && !isActionBusy;
  const canTinderDismiss =
    hasSwipeDismiss && !isDismissed && !hasSavedTransition && !isActionBusy;
  const canPullUpNext = hasSwipeNext && hasNextItem && canVerticalPage;
  const canPullDownPrev = hasSwipePrev && hasPrevItem && canVerticalPage;
  const canEditSummary =
    hasUpdateSummary &&
    (item.ingestStatus === "ready" || item.ingestStatus === "partial");
  const baseArticleClass =
    "@container relative z-10 flex min-h-0 min-w-0 flex-1 flex-col bg-card shadow-sm";
  const hairlineVariant = resolveHairlineVariant(saveStage, effectiveDismissStage);
  const titleClassName = isPendingIngest(item)
    ? "mt-2.5 [overflow-wrap:anywhere] sm:mt-2 break-all font-mono text-base text-muted-foreground"
    : "mt-2.5 [overflow-wrap:anywhere] sm:mt-2 font-sans text-2xl font-semibold leading-snug tracking-tight text-foreground text-balance";

  return {
    isSavedActive,
    isActionBusy,
    isDismissInFlight,
    canTinderDismiss,
    canPullUpNext,
    canPullDownPrev,
    canEditSummary,
    isWorking: item.ingestStatus === "queued" || item.ingestStatus === "processing",
    canRetry:
      hasRetry && (item.ingestStatus === "failed" || item.ingestStatus === "partial"),
    effectiveDismissStage,
    hairlineVariant,
    titleClassName,
    articleClassName: shouldFadeMount
      ? `${baseArticleClass} motion-safe:animate-in motion-safe:fade-in duration-150 ease-out`
      : baseArticleClass,
  };
}

function buildAdjacentOverlayProps(params: {
  navigationMeta?: ReaderNavigationMeta;
  canPullUpNext: boolean;
  canPullDownPrev: boolean;
  nextItem?: NewsItemDto | null;
  prevItem?: NewsItemDto | null;
  hideDecisionBar: boolean;
  showDismissStatus: boolean;
}) {
  const {
    navigationMeta,
    canPullUpNext,
    canPullDownPrev,
    nextItem,
    prevItem,
    hideDecisionBar,
    showDismissStatus,
  } = params;
  return {
    nextItem: canPullUpNext ? (nextItem ?? null) : null,
    prevItem: canPullDownPrev ? (prevItem ?? null) : null,
    nextNavigationMeta: navigationMeta
      ? {
          currentIndex: navigationMeta.currentIndex + 1,
          totalCount: navigationMeta.totalCount,
        }
      : undefined,
    prevNavigationMeta: navigationMeta
      ? {
          currentIndex: Math.max(0, navigationMeta.currentIndex - 1),
          totalCount: navigationMeta.totalCount,
        }
      : undefined,
    showFloatingDismissStatus: hideDecisionBar && showDismissStatus,
    contentStackBottomPadding: hideDecisionBar
      ? "pb-[max(2.5rem,env(safe-area-inset-bottom))]"
      : "pb-6",
  };
}

function buildArticleDataAttrs(
  saveStage: NewsSaveStage | null,
  animateSaveEnter: boolean,
  effectiveDismissStage: NewsDismissStage | null,
  animateDismissEnter: boolean
) {
  return {
    "data-save-stage": saveStage ?? undefined,
    "data-save-enter": animateSaveEnter ? "true" : undefined,
    "data-dismiss-stage": effectiveDismissStage ?? undefined,
    "data-dismiss-enter": animateDismissEnter ? "true" : undefined,
  };
}

/** Inline reader for the selected item; remount it per item (`key={item.id}`) to reset drafts. */
function useCoverImageState(safeThumbnailUrl: string | undefined) {
  const [prevUrl, setPrevUrl] = useState(safeThumbnailUrl);
  const [skipFade, setSkipFade] = useState(() => isThumbReady(safeThumbnailUrl));
  const [failed, setFailed] = useState(() => isThumbFailed(safeThumbnailUrl));
  const [loaded, setLoaded] = useState(skipFade);

  if (safeThumbnailUrl !== prevUrl) {
    const ready = isThumbReady(safeThumbnailUrl);
    setPrevUrl(safeThumbnailUrl);
    setSkipFade(ready);
    setFailed(isThumbFailed(safeThumbnailUrl));
    setLoaded(ready);
  }

  const handleLoad = (img: HTMLImageElement) => {
    markThumbLoaded(safeThumbnailUrl, img);
    setLoaded(true);
  };
  const handleError = () => {
    markThumbFailed(safeThumbnailUrl);
    setFailed(true);
  };

  return { skipFade, failed, loaded, handleLoad, handleError };
}

export function NewsReaderPanel({
  item,
  sourceName,
  duplicateTitle,
  navigationMeta,
  isUpdating = false,
  isDeleting = false,
  isRetrying = false,
  isDismissing = false,
  saveStage = null,
  saveTarget,
  animateSaveEnter = false,
  dismissStage = null,
  animateDismissEnter = false,
  onToggleRead,
  onToggleSave,
  onUnarchive,
  onDismiss,
  onDelete,
  onUpdateTags,
  onUpdateNote,
  onUpdateSummary,
  onOpenExternal,
  onSendToLesson,
  onOpenItem,
  onRetry,
  onResummarize,
  onAnalyzePass,
  onActivateAnalysis,
  animateMount = true,
  onDoubleTapSave,
  onSwipeDismiss,
  onSwipeNext,
  onSwipePrev,
  nextItem,
  nextItemSourceName,
  prevItem,
  prevItemSourceName,
  hideDecisionBar = false,
}: NewsReaderPanelProps) {
  const safeThumbnailUrl = item.thumbnailUrl ? toSafeHttpHref(item.thumbnailUrl) : undefined;
  const coverState = useCoverImageState(safeThumbnailUrl);
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const [hasSavedTransition, setHasSavedTransition] = useState(false);
  const [isEditingSummary, setIsEditingSummary] = useState(false);
  const [isAskAbotOpen, setIsAskAbotOpen] = useState(false);
  const activeRunId =
    item.analyses?.find((a) => a.isActive)?.id ?? item.analyses?.[0]?.id ?? "";
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string>(activeRunId);
  const [prevActiveRunId, setPrevActiveRunId] = useState<string>(activeRunId);
  if (activeRunId !== prevActiveRunId) {
    setPrevActiveRunId(activeRunId);
    setSelectedAnalysisId(activeRunId);
  }
  const displayedItem = resolveDisplayedItem(item, selectedAnalysisId);
  // Lock fade-on-mount at initial mount so clearing animateSaveEnter/animateDismissEnter later never re-triggers animate-in
  const [shouldFadeMount] = useState(
    () => animateMount && !animateSaveEnter && !animateDismissEnter
  );
  const articleRef = useRef<HTMLElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const dismissStampRef = useRef<HTMLDivElement>(null);
  const nextSheetRef = useRef<HTMLDivElement>(null);
  const prevSheetRef = useRef<HTMLDivElement>(null);

  const flags = resolveReaderPanelFlags({
    item,
    saveStage,
    dismissStage,
    isUpdating,
    isDeleting,
    isDismissing,
    hasSavedTransition,
    shouldFadeMount,
    hasSwipeDismiss: Boolean(onSwipeDismiss),
    hasSwipeNext: Boolean(onSwipeNext),
    hasNextItem: Boolean(nextItem),
    hasSwipePrev: Boolean(onSwipePrev),
    hasPrevItem: Boolean(prevItem),
    isEditingSummary,
    isAskAbotOpen,
    hasUpdateSummary: Boolean(onUpdateSummary),
    hasRetry: Boolean(onRetry),
  });

  const showDismissStatus = useDelayedDismissStatus(
    flags.effectiveDismissStage === "dismissing",
    !onSwipeDismiss
  );

  useTinderSwipe(
    articleRef,
    scrollBodyRef,
    dismissStampRef,
    flags.canTinderDismiss,
    () => onSwipeDismiss?.(item),
    flags.isDismissInFlight
  );

  usePullUpNext({
    scrollRef: scrollBodyRef,
    nextSheetRef,
    prevSheetRef,
    canNext: flags.canPullUpNext,
    canPrev: flags.canPullDownPrev,
    onNext: () => onSwipeNext?.(item),
    onPrev: () => onSwipePrev?.(item),
  });

  const triggerDoubleTapSave = () => {
    if (onDoubleTapSave) {
      onDoubleTapSave(item);
      return;
    }
    if (!flags.isSavedActive) {
      setHasSavedTransition(true);
      onToggleSave(item);
    }
  };

  const { burst: saveBurst, handleMouseDown, handleClick, handleDoubleClick } = useDoubleTapSave(
    articleRef,
    !flags.isActionBusy,
    triggerDoubleTapSave
  );

  // Feed polling hands us a new `item` object every few seconds; keep the latest values in refs
  // so the auto-read timer below restarts only when the item or its read status really changes.
  const latestItemRef = useRef(item);
  const onToggleReadRef = useRef(onToggleRead);
  useEffect(() => {
    latestItemRef.current = item;
    onToggleReadRef.current = onToggleRead;
  });

  const { id: itemId, reviewStatus, readState, possibleDuplicateOfId } = item;

  // Auto-mark unread items as read after viewing the panel for 3 seconds
  useEffect(() => {
    if (reviewStatus === "dismissed" || readState !== "unread") return;
    const timer = window.setTimeout(() => {
      onToggleReadRef.current(latestItemRef.current, "read");
    }, AUTO_READ_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [itemId, reviewStatus, readState]);

  const articleDataAttrs = buildArticleDataAttrs(
    saveStage,
    animateSaveEnter,
    flags.effectiveDismissStage,
    animateDismissEnter
  );
  const overlayProps = buildAdjacentOverlayProps({
    navigationMeta,
    canPullUpNext: flags.canPullUpNext,
    canPullDownPrev: flags.canPullDownPrev,
    nextItem,
    prevItem,
    hideDecisionBar,
    showDismissStatus,
  });

  return (
    <article
      ref={articleRef}
      aria-label={item.title}
      {...articleDataAttrs}
      className={flags.articleClassName}
    >
      <ReaderProgressHairline variant={flags.hairlineVariant} />
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          ref={scrollBodyRef}
          onMouseDown={handleMouseDown}
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
          className="news-reader-scroll-body min-h-0 flex-1 touch-manipulation overflow-y-auto overflow-x-hidden overscroll-contain"
        >
          <div
            className={cn(
              "news-reader-content-stack mx-auto w-full min-w-0 max-w-2xl px-4 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-7 sm:py-5",
              overlayProps.contentStackBottomPadding
            )}
          >
            <ReaderMetaBar
              item={displayedItem}
              sourceName={sourceName}
              navigationMeta={navigationMeta}
            />

            <h1 className={flags.titleClassName}>
              {formatNewsTitle(displayedItem)}
            </h1>

            <ReaderActionToolbar
              item={item}
              canEditSummary={flags.canEditSummary}
              isEditingSummary={isEditingSummary}
              isActionBusy={flags.isActionBusy}
              isRetrying={isRetrying}
              onToggleEditSummary={() => setIsEditingSummary((open) => !open)}
              onResummarize={onResummarize}
              onAnalyzePass={onAnalyzePass}
              onOpenAskAbot={() => setIsAskAbotOpen(true)}
              onSendToLesson={onSendToLesson}
              onOpenExternal={onOpenExternal}
            />

            {item.analyses && item.analyses.length > 1 && (
              <ReaderAnalysisTabs
                analyses={item.analyses}
                selectedId={selectedAnalysisId}
                isBusy={flags.isActionBusy || Boolean(isRetrying)}
                onSelect={setSelectedAnalysisId}
                onActivate={
                  onActivateAnalysis
                    ? (analysisId) => onActivateAnalysis(item, analysisId)
                    : undefined
                }
              />
            )}

            {isEditingSummary && onUpdateSummary ? (
              <ReaderSummaryEditor
                item={displayedItem}
                isBusy={flags.isActionBusy}
                onCancel={() => setIsEditingSummary(false)}
                onSave={async (patch) => {
                  await onUpdateSummary(item, patch);
                  setIsEditingSummary(false);
                }}
              />
            ) : (
              <ReaderArticleBody
                item={displayedItem}
                safeThumbnailUrl={safeThumbnailUrl}
                thumbFailed={coverState.failed}
                thumbLoaded={coverState.loaded}
                skipThumbFade={coverState.skipFade}
                possibleDuplicateOfId={possibleDuplicateOfId}
                duplicateTitle={duplicateTitle}
                reviewStatus={reviewStatus}
                isUpdating={isUpdating}
                isDeleting={isDeleting}
                isDismissing={flags.isDismissInFlight}
                isRetrying={isRetrying}
                isWorking={flags.isWorking}
                canRetry={flags.canRetry}
                onThumbLoad={coverState.handleLoad}
                onThumbError={coverState.handleError}
                onOpenItem={onOpenItem}
                onDismiss={onDismiss}
                onRetry={onRetry}
                onAnalyzePass={
                  onAnalyzePass ? (target, pass) => onAnalyzePass(target, pass) : undefined
                }
              />
            )}

            {onUpdateNote && (
              <ReaderPersonalNote
                item={item}
                isActionBusy={flags.isActionBusy}
                readOnly={isMobile}
                onUpdateNote={onUpdateNote}
              />
            )}

            <ReaderTagsAside
              item={item}
              isActionBusy={flags.isActionBusy}
              readOnly={isMobile}
              onUpdateTags={onUpdateTags}
            />
          </div>
        </div>
        <ReaderGestureOverlays
          dismissStampRef={dismissStampRef}
          nextSheetRef={nextSheetRef}
          prevSheetRef={prevSheetRef}
          nextItem={overlayProps.nextItem}
          nextItemSourceName={nextItemSourceName}
          nextNavigationMeta={overlayProps.nextNavigationMeta}
          prevItem={overlayProps.prevItem}
          prevItemSourceName={prevItemSourceName}
          prevNavigationMeta={overlayProps.prevNavigationMeta}
          showFloatingDismissStatus={overlayProps.showFloatingDismissStatus}
          saveBurst={saveBurst}
        />
      </div>

      {!hideDecisionBar && (
        <NewsDecisionBar
          item={item}
          isBusy={flags.isActionBusy}
          isDeleting={isDeleting}
          saveStage={saveStage}
          saveTarget={saveTarget}
          dismissStage={flags.effectiveDismissStage}
          showDismissStatus={showDismissStatus}
          onToggleSave={onToggleSave}
          onUnarchive={onUnarchive}
          onDelete={onDelete}
          onSendToLesson={onSendToLesson}
          externalHref={toSafeHttpHref(item.canonicalUrl)}
          onOpenExternal={onOpenExternal}
        />
      )}

      <AskAbotNewsSheet
        open={isAskAbotOpen}
        item={item}
        onClose={() => setIsAskAbotOpen(false)}
      />
    </article>
  );
}

export { NewsReaderSkeleton } from "./NewsSkeletons";
