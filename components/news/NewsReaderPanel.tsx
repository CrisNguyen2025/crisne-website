"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  RotateCw,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import { useTinderSwipe } from "@/hooks/use-tinder-swipe";
import { formatNewsContentType } from "@/lib/news/content-type";
import {
  MAX_TAKEAWAY_LENGTH,
  type AnalysisPassType,
  type ExtractionMethod,
  type NewsItemAnalysisDto,
  type NewsItemDto,
  type SignalLevel,
  type SummarizePreset,
} from "@/lib/news/schemas";
import { dayjs } from "@/lib/roadmap/date-utils";
import { lessonPath } from "@/lib/roadmap/paths";
import { prefersReducedMotion } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PublicationControl } from "@/components/publication/PublicationControl";
import { AskAbotNewsSheet } from "./AskAbotNewsSheet";
import { EmphasisText } from "./EmphasisText";
import { NewsDecisionBar, type NewsDismissStage, type NewsSaveStage } from "./NewsDecisionBar";
import { PlatformIcon, formatNewsTitle, isPendingIngest } from "./NewsCard";

interface NewsReaderPanelProps {
  item: NewsItemDto;
  duplicateTitle?: string;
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
  /** Optional close button for narrow screens when rendered inside the slide-over drawer. */
  onCloseDrawer?: () => void;
  /** TikTok-like double tap save inside the article body (stays on the current post). */
  onDoubleTapSave?: (item: NewsItemDto) => void;
  /** Right-to-left horizontal swipe inside the mobile reader to dismiss and advance to next post. */
  onSwipeDismiss?: (item: NewsItemDto) => void;
}

const METHOD_LABELS: Record<ExtractionMethod, string> = {
  captions: "Captions",
  description: "Description",
  article: "Article",
  whisper: "Whisper",
  vision: "Vision Slides",
  hybrid: "Hybrid (Voice + Slides)",
  metadata_only: "Metadata only",
};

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

function ReaderGestureOverlays({
  dismissStampRef,
  saveBurst,
}: {
  dismissStampRef: React.RefObject<HTMLDivElement | null>;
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

const SIGNAL_BADGES: Record<SignalLevel, { label: string; className: string }> = {
  high: {
    label: "Tín hiệu cao",
    className: "bg-[var(--status-known-bg)] text-[var(--status-known)]",
  },
  medium: {
    label: "Tín hiệu vừa",
    className: "bg-muted text-foreground",
  },
  low: {
    label: "Tham khảo nhanh",
    className: "bg-muted text-muted-foreground",
  },
};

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

const PRESET_LABELS: Record<SummarizePreset, string> = {
  balanced: "Cân bằng",
  deep_technical: "Đào sâu kỹ thuật",
  actionable: "Thực chiến / Code",
};

function ReaderMetaBar({
  item,
  contentTypeLabel,
  onCloseDrawer,
}: {
  item: NewsItemDto;
  contentTypeLabel: string | null;
  onCloseDrawer?: () => void;
}) {
  const signalMeta = item.summaryMeta?.signalLevel
    ? SIGNAL_BADGES[item.summaryMeta.signalLevel]
    : null;
  const presetLabel =
    item.summaryMeta?.preset && item.summaryMeta.preset !== "balanced"
      ? PRESET_LABELS[item.summaryMeta.preset]
      : null;

  return (
    <div className="flex min-w-0 items-start gap-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        <PlatformIcon platform={item.platform} />
        <span className="truncate">
          {item.domain}
          {item.author ? ` · ${item.author}` : ""}
        </span>
        {item.publishedAt ? (
          <time dateTime={item.publishedAt} title="Ngày tạo gốc của bài tin">
            · Ngày gốc {dayjs(item.publishedAt).format("DD/MM/YYYY HH:mm")}
          </time>
        ) : (
          <time dateTime={item.createdAt} title="Thời điểm crawl vào News">
            · Crawl {dayjs(item.createdAt).format("DD/MM/YYYY HH:mm")}
          </time>
        )}
        {item.extractionMethod && (
          <span className="rounded-md bg-muted px-1.5 py-0.5">
            via {METHOD_LABELS[item.extractionMethod]}
          </span>
        )}
        {contentTypeLabel && (
          <span className="rounded-md bg-[var(--editorial-accent-soft)] px-1.5 py-0.5 font-medium text-[var(--editorial-accent)]">
            {contentTypeLabel}
          </span>
        )}
        {signalMeta && (
          <span className={`rounded-md px-1.5 py-0.5 font-medium ${signalMeta.className}`}>
            {signalMeta.label}
          </span>
        )}
        {presetLabel && (
          <span className="rounded-md border border-border px-1.5 py-0.5 text-muted-foreground">
            {presetLabel}
          </span>
        )}
      </div>
      {onCloseDrawer && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onCloseDrawer}
          aria-label="Đóng bài đọc"
          title="Đóng bài đọc"
          className="-mt-1 shrink-0 text-muted-foreground xl:hidden cursor-pointer"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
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

function ReaderActionToolbar({
  item,
  canEditSummary,
  isEditingSummary,
  isRetrying,
  onToggleEditSummary,
  onResummarize,
  onAnalyzePass,
  onOpenAskAbot,
  onOpenExternal,
}: {
  item: NewsItemDto;
  canEditSummary: boolean;
  isEditingSummary: boolean;
  isRetrying?: boolean;
  onToggleEditSummary: () => void;
  onResummarize?: (item: NewsItemDto, preset?: SummarizePreset) => void;
  onAnalyzePass?: (
    item: NewsItemDto,
    passType: AnalysisPassType,
    preset?: SummarizePreset
  ) => void;
  onOpenAskAbot: () => void;
  onOpenExternal: (item: NewsItemDto) => void;
}) {
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const presetWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!presetMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (presetWrapRef.current && !presetWrapRef.current.contains(e.target as Node)) {
        setPresetMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPresetMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [presetMenuOpen]);

  const linkedLesson = item.archivedAt ? item.linkedLessons?.[0] : undefined;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-1.5 border-b border-border pb-4 sm:mt-3 sm:pb-3">
      <a
        href={toSafeHttpHref(item.canonicalUrl)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => onOpenExternal(item)}
        className="relative inline-flex h-9 items-center gap-1.5 rounded-full bg-muted px-3 text-xs font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-accent active:scale-[0.98] pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:h-8 sm:text-sm"
      >
        <ExternalLink className="size-4" />
        Mở nguồn gốc
      </a>
      <PublicationControl
        key={item.id}
        endpoint={`/api/news/${encodeURIComponent(item.id)}/publication`}
        initialToken={item.publicationToken}
      />
      {canEditSummary && (
        <Button
          type="button"
          variant={isEditingSummary ? "secondary" : "ghost"}
          size="sm"
          onClick={onToggleEditSummary}
          aria-pressed={isEditingSummary}
          className="h-9 gap-1.5 rounded-full px-3 text-xs sm:h-8 sm:text-sm cursor-pointer"
        >
          <Pencil className="size-3.5" aria-hidden="true" />
          <span>Sửa tóm tắt</span>
        </Button>
      )}
      {(onAnalyzePass || onResummarize) &&
        (item.ingestStatus === "ready" || item.ingestStatus === "partial") && (
        <div ref={presetWrapRef} className="relative">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isRetrying}
            aria-label={onAnalyzePass ? "Phân tích tiếp (Tóm tắt lại)" : "Tóm tắt lại"}
            aria-haspopup="menu"
            aria-expanded={presetMenuOpen}
            onClick={() => setPresetMenuOpen((prev) => !prev)}
            className="h-9 gap-1.5 rounded-full px-3 text-xs sm:h-8 sm:text-sm cursor-pointer"
          >
            <RotateCw className={`size-3.5${isRetrying ? " animate-spin" : ""}`} aria-hidden="true" />
            <span>{onAnalyzePass ? "Phân tích tiếp" : "Tóm tắt lại"}</span>
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </Button>
          {presetMenuOpen && (
            <div
              role="menu"
              aria-label="Chọn kiểu phân tích tiếp"
              className="absolute left-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-border bg-card p-1.5 shadow-lg"
            >
              {onAnalyzePass &&
                (item.platform === "tiktok" ||
                  item.platform === "youtube" ||
                  item.platform === "facebook") && (
                  <div className="mb-1 border-b border-border/70 pb-1">
                    <p className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
                      Bóc thêm từ nguồn
                    </p>
                    {EXTRACTION_PASS_OPTIONS.map((opt) => {
                      const alreadyDone = Boolean(
                        item.analyses?.some(
                          (run) =>
                            run.passType === opt.value || run.extractionMethod === opt.value
                        )
                      );
                      return (
                        <Button
                          key={opt.value}
                          type="button"
                          role="menuitem"
                          variant="ghost"
                          onClick={() => {
                            setPresetMenuOpen(false);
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
                  </div>
                )}
              {onAnalyzePass && (
                <p className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  Góc nhìn tóm tắt (giữ bản cũ)
                </p>
              )}
              {PRESET_OPTIONS.map((opt) => {
                const alreadyDone = Boolean(
                  item.analyses?.some((run) => run.preset === opt.value)
                );
                return (
                  <Button
                    key={opt.value}
                    type="button"
                    role="menuitem"
                    variant="ghost"
                    onClick={() => {
                      setPresetMenuOpen(false);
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
          )}
        </div>
      )}
      {(item.ingestStatus === "ready" || item.ingestStatus === "partial") && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onOpenAskAbot}
          className="h-9 gap-1.5 rounded-full px-3 text-xs text-[var(--editorial-accent)] sm:h-8 sm:text-sm cursor-pointer"
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span>Hỏi Cbot</span>
        </Button>
      )}
      {linkedLesson && (
        <Link
          href={lessonPath(linkedLesson.roadmapSlug, linkedLesson.lessonSlug)}
          className="inline-flex h-9 max-w-full items-center gap-1 rounded-full bg-[var(--editorial-accent-soft)] px-3 text-xs font-medium text-[var(--editorial-accent)] transition-opacity hover:opacity-85 sm:h-8"
        >
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{linkedLesson.title}</span>
        </Link>
      )}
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

function ReaderArticleBody({
  item,
  safeThumbnailUrl,
  thumbFailed,
  thumbLoaded,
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
  possibleDuplicateOfId: string | null;
  duplicateTitle?: string;
  reviewStatus: NewsItemDto["reviewStatus"];
  isUpdating: boolean;
  isDeleting: boolean;
  isDismissing: boolean;
  isRetrying: boolean;
  isWorking: boolean;
  canRetry: boolean;
  onThumbLoad: () => void;
  onThumbError: () => void;
  onOpenItem?: (itemId: string) => void;
  onDismiss: (item: NewsItemDto) => void;
  onRetry?: (item: NewsItemDto) => void;
  onAnalyzePass?: (item: NewsItemDto, passType: AnalysisPassType) => void;
}) {
  const summaryMeta = item.summaryMeta;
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
            onLoad={onThumbLoad}
            onError={onThumbError}
            className={`h-full w-full object-cover transition-opacity duration-200 ${
              thumbLoaded ? "opacity-100" : "opacity-0"
            }`}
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
  onUpdateNote,
}: {
  item: NewsItemDto;
  isActionBusy: boolean;
  onUpdateNote: (item: NewsItemDto, personalNote: string | null) => Promise<void>;
}) {
  const [noteDraft, setNoteDraft] = useState(item.personalNote ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const normalizedCurrent = (item.personalNote ?? "").trim();
  const normalizedDraft = noteDraft.trim();
  const isDirty = normalizedDraft !== normalizedCurrent;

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
  onUpdateTags,
}: {
  item: NewsItemDto;
  isActionBusy: boolean;
  onUpdateTags: (item: NewsItemDto, tags: string[]) => Promise<void>;
}) {
  const [tagInput, setTagInput] = useState("");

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
  hasRetry: boolean;
}) {
  const isDismissed = item.reviewStatus === "dismissed";
  const isSavedActive = item.isSaved && !isDismissed;
  const effectiveDismissStage = dismissStage ?? (isDismissing ? "dismissing" : null);
  const isDismissInFlight = isDismissing || Boolean(effectiveDismissStage);
  const isActionBusy =
    isUpdating || isDeleting || isDismissInFlight || Boolean(saveStage);
  const canTinderDismiss =
    hasSwipeDismiss && !isDismissed && !hasSavedTransition && !isActionBusy;
  const baseArticleClass =
    "@container relative z-10 flex min-h-0 min-w-0 flex-1 flex-col bg-card shadow-sm";
  const hairlineVariant = resolveHairlineVariant(saveStage, effectiveDismissStage);

  return {
    isSavedActive,
    isActionBusy,
    isDismissInFlight,
    canTinderDismiss,
    isWorking: item.ingestStatus === "queued" || item.ingestStatus === "processing",
    canRetry:
      hasRetry && (item.ingestStatus === "failed" || item.ingestStatus === "partial"),
    effectiveDismissStage,
    hairlineVariant,
    articleClassName: shouldFadeMount
      ? `${baseArticleClass} motion-safe:animate-in motion-safe:fade-in duration-150 ease-out`
      : baseArticleClass,
  };
}

/** Inline reader for the selected item; remount it per item (`key={item.id}`) to reset drafts. */
export function NewsReaderPanel({
  item,
  duplicateTitle,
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
  onCloseDrawer,
  onDoubleTapSave,
  onSwipeDismiss,
}: NewsReaderPanelProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const [thumbLoaded, setThumbLoaded] = useState(false);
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
  const viewedAnalysis = item.analyses?.find((a) => a.id === selectedAnalysisId) ?? null;
  const displayedItem: NewsItemDto = viewedAnalysis
    ? {
        ...item,
        title: viewedAnalysis.title,
        tldr: viewedAnalysis.tldr,
        takeaways: viewedAnalysis.takeaways,
        summaryMeta: viewedAnalysis.summaryMeta,
        extractionMethod: viewedAnalysis.extractionMethod,
      }
    : item;
  // Lock fade-on-mount at initial mount so clearing animateSaveEnter/animateDismissEnter later never re-triggers animate-in
  const [shouldFadeMount] = useState(
    () => animateMount && !animateSaveEnter && !animateDismissEnter
  );
  const articleRef = useRef<HTMLElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const dismissStampRef = useRef<HTMLDivElement>(null);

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

  const contentTypeLabel = isPendingIngest(item) ? null : formatNewsContentType(item.tags);
  const safeThumbnailUrl = item.thumbnailUrl ? toSafeHttpHref(item.thumbnailUrl) : undefined;

  return (
    <article
      ref={articleRef}
      aria-label={item.title}
      data-save-stage={saveStage ?? undefined}
      data-save-enter={animateSaveEnter ? "true" : undefined}
      data-dismiss-stage={flags.effectiveDismissStage ?? undefined}
      data-dismiss-enter={animateDismissEnter ? "true" : undefined}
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
          <div className="news-reader-content-stack mx-auto w-full min-w-0 max-w-2xl px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-6 sm:px-7 sm:py-5">
            <ReaderMetaBar
              item={displayedItem}
              contentTypeLabel={contentTypeLabel}
              onCloseDrawer={onCloseDrawer}
            />

            <h1
              className={`mt-2.5 [overflow-wrap:anywhere] sm:mt-2 ${
                isPendingIngest(item)
                  ? "break-all font-mono text-base text-muted-foreground"
                  : "font-sans text-2xl font-semibold leading-snug tracking-tight text-foreground text-balance"
              }`}
            >
              {formatNewsTitle(displayedItem)}
            </h1>

            <ReaderActionToolbar
              item={item}
              canEditSummary={
                Boolean(onUpdateSummary) &&
                (item.ingestStatus === "ready" || item.ingestStatus === "partial")
              }
              isEditingSummary={isEditingSummary}
              isRetrying={isRetrying}
              onToggleEditSummary={() => setIsEditingSummary((open) => !open)}
              onResummarize={onResummarize}
              onAnalyzePass={onAnalyzePass}
              onOpenAskAbot={() => setIsAskAbotOpen(true)}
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
                thumbFailed={thumbFailed}
                thumbLoaded={thumbLoaded}
                possibleDuplicateOfId={possibleDuplicateOfId}
                duplicateTitle={duplicateTitle}
                reviewStatus={reviewStatus}
                isUpdating={isUpdating}
                isDeleting={isDeleting}
                isDismissing={flags.isDismissInFlight}
                isRetrying={isRetrying}
                isWorking={flags.isWorking}
                canRetry={flags.canRetry}
                onThumbLoad={() => setThumbLoaded(true)}
                onThumbError={() => setThumbFailed(true)}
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
                onUpdateNote={onUpdateNote}
              />
            )}

            <ReaderTagsAside
              item={item}
              isActionBusy={flags.isActionBusy}
              onUpdateTags={onUpdateTags}
            />
          </div>
        </div>
        <ReaderGestureOverlays dismissStampRef={dismissStampRef} saveBurst={saveBurst} />
      </div>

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

      <AskAbotNewsSheet
        open={isAskAbotOpen}
        item={item}
        onClose={() => setIsAskAbotOpen(false)}
      />
    </article>
  );
}

export { NewsReaderSkeleton } from "./NewsSkeletons";
