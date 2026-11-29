"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkCheck,
  ExternalLink,
  Loader2,
  Plus,
  RotateCw,
  Trash2,
  X,
} from "lucide-react";
import { useTinderSwipe } from "@/hooks/use-tinder-swipe";
import { formatNewsContentType } from "@/lib/news/content-type";
import type { ExtractionMethod, NewsItemDto } from "@/lib/news/schemas";
import { dayjs } from "@/lib/roadmap/date-utils";
import { prefersReducedMotion } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { AddToLessonSheet } from "./AddToLessonSheet";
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
  onDismiss: (item: NewsItemDto) => void;
  onReopen: (item: NewsItemDto) => void;
  onDelete: (item: NewsItemDto) => void;
  onUpdateTags: (item: NewsItemDto, tags: string[]) => Promise<void>;
  onOpenExternal: (item: NewsItemDto) => void;
  /** Re-queues a failed or partial item; the retry button is hidden when omitted */
  onRetry?: (item: NewsItemDto) => void;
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
  metadata_only: "Metadata only",
};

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

function ReaderMetaBar({
  item,
  publishedAt,
  contentTypeLabel,
  onCloseDrawer,
}: {
  item: NewsItemDto;
  publishedAt: string;
  contentTypeLabel: string | null;
  onCloseDrawer?: () => void;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        <PlatformIcon platform={item.platform} />
        <span className="truncate">
          {item.domain}
          {item.author ? ` · ${item.author}` : ""}
        </span>
        <time dateTime={publishedAt}>· {dayjs(publishedAt).format("DD/MM/YYYY HH:mm")}</time>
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
  isSummaryReady,
  isActionBusy,
  isDeleting,
  isDismissing,
  confirmDelete,
  onOpenExternal,
  onDelete,
  onSetConfirmDelete,
}: {
  item: NewsItemDto;
  isSummaryReady: boolean;
  isActionBusy: boolean;
  isDeleting: boolean;
  isDismissing: boolean;
  confirmDelete: boolean;
  onOpenExternal: (item: NewsItemDto) => void;
  onDelete: (item: NewsItemDto) => void;
  onSetConfirmDelete: (next: boolean) => void;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-1 border-b border-border pb-4 sm:gap-1.5">
      <a
        href={toSafeHttpHref(item.canonicalUrl)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => onOpenExternal(item)}
        className="relative inline-flex h-9 items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-accent active:scale-[0.98] pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:h-8 sm:gap-1.5 sm:px-2 sm:text-sm"
      >
        <ExternalLink className="size-4" />
        Mở nguồn gốc
      </a>
      {isSummaryReady && <AddToLessonSheet item={item} isDisabled={isActionBusy} />}
      {confirmDelete ? (
        <span className="inline-flex items-center gap-1.5 motion-safe:animate-in motion-safe:fade-in duration-150 sm:gap-1">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isActionBusy}
            onClick={() => onDelete(item)}
            className="h-9 bg-destructive px-3 text-xs font-medium text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground cursor-pointer sm:h-8 sm:px-2.5"
          >
            {isDeleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            Xác nhận xoá
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isDeleting || isDismissing}
            onClick={() => onSetConfirmDelete(false)}
            className="h-9 px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground cursor-pointer sm:h-8 sm:px-2"
          >
            Huỷ
          </Button>
        </span>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isActionBusy}
          onClick={() => onSetConfirmDelete(true)}
          className="ml-auto h-9 gap-1 px-1.5 text-xs font-normal text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer sm:ml-0 sm:h-8 sm:gap-1.5 sm:px-2 sm:text-sm"
        >
          <Trash2 className="size-4" />
          Xoá
        </Button>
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

function ReaderArticleBody({
  item,
  safeThumbnailUrl,
  thumbFailed,
  possibleDuplicateOfId,
  duplicateTitle,
  reviewStatus,
  isUpdating,
  isDeleting,
  isDismissing,
  isRetrying,
  isWorking,
  canRetry,
  onThumbError,
  onOpenItem,
  onDismiss,
  onRetry,
}: {
  item: NewsItemDto;
  safeThumbnailUrl?: string;
  thumbFailed: boolean;
  possibleDuplicateOfId: string | null;
  duplicateTitle?: string;
  reviewStatus: NewsItemDto["reviewStatus"];
  isUpdating: boolean;
  isDeleting: boolean;
  isDismissing: boolean;
  isRetrying: boolean;
  isWorking: boolean;
  canRetry: boolean;
  onThumbError: () => void;
  onOpenItem?: (itemId: string) => void;
  onDismiss: (item: NewsItemDto) => void;
  onRetry?: (item: NewsItemDto) => void;
}) {
  return (
    <div className="news-article-body-blocks min-w-0">
      {safeThumbnailUrl && !thumbFailed && (
        <div className="mt-5 overflow-hidden rounded-xl border border-border bg-muted">
          <Image
            src={safeThumbnailUrl}
            alt={item.title}
            width={960}
            height={540}
            unoptimized
            onError={onThumbError}
            className="max-h-60 w-full object-cover"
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

      {item.extractionError && (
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
      )}

      {isWorking && (
        <div className="mt-5 flex items-center gap-2 rounded-lg bg-[var(--status-learning-bg)] px-3 py-2.5 text-sm text-[var(--status-learning)]">
          <Loader2 className="size-4 shrink-0 animate-spin" />
          {item.ingestStatus === "processing"
            ? "Đang trích xuất và tóm tắt"
            : "Đang chờ trong hàng đợi"}
        </div>
      )}

      {item.tldr && (
        <section
          aria-label="Tóm tắt chính"
          className="mt-6 border-l-2 border-[var(--editorial-accent)] pl-4"
        >
          <p className="[overflow-wrap:anywhere] text-base leading-relaxed text-foreground">
            {item.tldr}
          </p>
        </section>
      )}

      {item.takeaways.length > 0 && (
        <section className="mt-7">
          <h2 className={SECTION_LABEL}>Ý chính</h2>
          <ul className="mt-2.5 list-disc space-y-2.5 pl-5 text-base leading-relaxed text-foreground [overflow-wrap:anywhere]">
            {item.takeaways.map((point, index) => (
              <li key={index}>
                <EmphasisText text={point} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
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
    <aside aria-label="Tag" className="mt-7 border-t border-border pb-4 pt-5">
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
  animateMount,
  animateSaveEnter,
  animateDismissEnter,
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
  animateMount: boolean;
  animateSaveEnter: boolean;
  animateDismissEnter: boolean;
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
  const shouldFadeMount = animateMount && !animateSaveEnter && !animateDismissEnter;
  const baseArticleClass =
    "@container relative z-10 flex min-h-0 min-w-0 flex-1 flex-col bg-card shadow-sm";
  const hairlineVariant = resolveHairlineVariant(saveStage, effectiveDismissStage);

  return {
    isSummaryReady: item.ingestStatus === "ready" && !isDismissed,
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
  onDismiss,
  onReopen,
  onDelete,
  onUpdateTags,
  onOpenExternal,
  onOpenItem,
  onRetry,
  animateMount = true,
  onCloseDrawer,
  onDoubleTapSave,
  onSwipeDismiss,
}: NewsReaderPanelProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [hasSavedTransition, setHasSavedTransition] = useState(false);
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
    animateMount,
    animateSaveEnter,
    animateDismissEnter,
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

  const publishedAt = item.publishedAt ?? item.createdAt;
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
          <div className="news-reader-content-stack mx-auto w-full min-w-0 max-w-180 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-6 sm:px-8 sm:py-8">
            <ReaderMetaBar
              item={item}
              publishedAt={publishedAt}
              contentTypeLabel={contentTypeLabel}
              onCloseDrawer={onCloseDrawer}
            />

            <h1
              className={`mt-2.5 [overflow-wrap:anywhere] ${
                isPendingIngest(item)
                  ? "break-all font-mono text-base text-muted-foreground"
                  : "font-sans text-2xl font-semibold leading-tight tracking-tight text-foreground text-balance sm:text-3xl"
              }`}
            >
              {formatNewsTitle(item)}
            </h1>

            <ReaderActionToolbar
              item={item}
              isSummaryReady={flags.isSummaryReady}
              isActionBusy={flags.isActionBusy}
              isDeleting={isDeleting}
              isDismissing={flags.isDismissInFlight}
              confirmDelete={confirmDelete}
              onOpenExternal={onOpenExternal}
              onDelete={onDelete}
              onSetConfirmDelete={setConfirmDelete}
            />

            <ReaderArticleBody
              item={item}
              safeThumbnailUrl={safeThumbnailUrl}
              thumbFailed={thumbFailed}
              possibleDuplicateOfId={possibleDuplicateOfId}
              duplicateTitle={duplicateTitle}
              reviewStatus={reviewStatus}
              isUpdating={isUpdating}
              isDeleting={isDeleting}
              isDismissing={flags.isDismissInFlight}
              isRetrying={isRetrying}
              isWorking={flags.isWorking}
              canRetry={flags.canRetry}
              onThumbError={() => setThumbFailed(true)}
              onOpenItem={onOpenItem}
              onDismiss={onDismiss}
              onRetry={onRetry}
            />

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
        saveStage={saveStage}
        saveTarget={saveTarget}
        dismissStage={flags.effectiveDismissStage}
        showDismissStatus={showDismissStatus}
        onToggleSave={onToggleSave}
        onReopen={onReopen}
      />
    </article>
  );
}

const SKELETON_BAR = "rounded bg-muted motion-safe:animate-pulse";

/** Placeholder with the panel's shape, shown on wide screens while the reader is not ready yet. */
export function NewsReaderSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải bài"
      className="@container hidden min-h-0 min-w-0 flex-1 flex-col bg-card xl:flex"
    >
      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="mx-auto w-full max-w-180 px-8 py-8">
          <div className={`h-3 w-56 ${SKELETON_BAR}`} />
          <div className={`mt-4 h-7 w-4/5 ${SKELETON_BAR}`} />
          <div className={`mt-2 h-7 w-3/5 ${SKELETON_BAR}`} />
          <div className="mt-4 flex gap-2">
            <div className={`h-8 w-32 ${SKELETON_BAR}`} />
            <div className={`h-8 w-28 ${SKELETON_BAR}`} />
          </div>

          <div className="mt-6 space-y-2.5 border-l-2 border-border pl-4">
            <div className={`h-3.5 w-full ${SKELETON_BAR}`} />
            <div className={`h-3.5 w-full ${SKELETON_BAR}`} />
            <div className={`h-3.5 w-2/3 ${SKELETON_BAR}`} />
            <div className="pt-5" />
            <div className={`h-3 w-16 ${SKELETON_BAR}`} />
            <div className={`h-3.5 w-11/12 ${SKELETON_BAR}`} />
            <div className={`h-3.5 w-4/5 ${SKELETON_BAR}`} />
            <div className={`h-3.5 w-5/6 ${SKELETON_BAR}`} />
          </div>

          <div className="mt-7 space-y-2.5 border-t border-border pt-5">
            <div className={`h-3 w-10 ${SKELETON_BAR}`} />
            <div className="flex flex-wrap gap-1.5">
              <div className={`h-5 w-14 ${SKELETON_BAR}`} />
              <div className={`h-5 w-20 ${SKELETON_BAR}`} />
              <div className={`h-5 w-12 ${SKELETON_BAR}`} />
            </div>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center border-t border-border px-8 py-3">
        <div className={`h-9 w-24 ${SKELETON_BAR}`} />
      </div>
    </div>
  );
}
