"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { CheckCheck, Loader2 } from "lucide-react";
import { useMounted, useOverlay } from "@/components/ui/dialog";
import { useSwipeDrawer } from "@/hooks/use-swipe-drawer";
import { cn, prefersReducedMotion } from "@/lib/utils";

const DRAWER_EXIT_MS = 220;

export interface DismissDeckPreview {
  title: string;
  domain: string;
  author?: string | null;
  tldr?: string | null;
  takeaways?: string[];
  thumbnailUrl?: string | null;
  extractionMethodLabel?: string | null;
  icon?: React.ReactNode;
}

export interface MobileDismissDeckState {
  nextItem?: DismissDeckPreview | null;
  remainingCount?: number;
  isProcessing?: boolean;
}

interface MobileNewsDrawerProps<T> {
  open: boolean;
  item: T | null;
  label: (item: T) => string;
  onClose: () => void;
  /** Render the Tinder dismiss deck underlay behind the reader card on left swipes. */
  showDismissDeck?: boolean;
  /** Optional preview & processing state for the Tinder dismiss underlay. */
  dismissDeck?: MobileDismissDeckState;
  children: (item: T) => React.ReactNode;
}

function TinderDeckPreviewCard({ dismissDeck }: { dismissDeck?: MobileDismissDeckState }) {
  const nextItem = dismissDeck?.nextItem;
  const remaining = dismissDeck?.remainingCount;

  if (nextItem) {
    return (
      <div className="tinder-deck-preview flex flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-background/80 px-4 py-2.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="size-1.5 rounded-full bg-[var(--status-known)]" aria-hidden="true" />
            Kế tiếp · Đã prefetch
          </span>
          {typeof remaining === "number" && remaining > 1 && (
            <span className="rounded-full border border-border bg-card px-2 py-0.5 font-medium text-foreground">
              Còn {remaining - 1} bài
            </span>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-hidden px-4 pt-4 pb-5">
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {nextItem.icon}
            <span className="truncate">
              {nextItem.domain}
              {nextItem.author ? ` · ${nextItem.author}` : ""}
            </span>
            {nextItem.extractionMethodLabel && (
              <span className="rounded-md bg-muted px-1.5 py-0.5">
                via {nextItem.extractionMethodLabel}
              </span>
            )}
          </div>
          <p className="mt-2.5 line-clamp-2 text-xl font-semibold leading-tight tracking-tight text-foreground">
            {nextItem.title}
          </p>
          {nextItem.thumbnailUrl && (
            <div className="mt-3.5 overflow-hidden rounded-xl border border-border bg-muted">
              <Image
                src={nextItem.thumbnailUrl}
                alt={nextItem.title}
                width={960}
                height={540}
                unoptimized
                className="max-h-36 w-full object-cover"
              />
            </div>
          )}
          {nextItem.tldr && (
            <p className="mt-4 line-clamp-3 border-l-2 border-[var(--editorial-accent)] pl-3 text-sm leading-relaxed text-foreground">
              {nextItem.tldr}
            </p>
          )}
          {nextItem.takeaways && nextItem.takeaways.length > 0 && (
            <ul className="mt-3.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground">
              {nextItem.takeaways.slice(0, 2).map((point, idx) => (
                <li key={idx} className="line-clamp-2">
                  {point}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  if (dismissDeck && nextItem === null) {
    return (
      <div className="tinder-deck-preview flex flex-1 flex-col items-center justify-center rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)]">
          <CheckCheck className="size-6" aria-hidden="true" />
        </span>
        <p className="mt-3 text-base font-semibold text-foreground">Bài cuối cùng</p>
        <p className="mt-1 max-w-60 text-xs leading-relaxed text-muted-foreground">
          Bỏ qua xong bài này là hết tin chờ xử lý.
        </p>
      </div>
    );
  }

  return (
    <div className="tinder-deck-preview flex-1 rounded-2xl border border-border bg-card/80 shadow-sm" />
  );
}

function TinderDeckUnderlay({ dismissDeck }: { dismissDeck?: MobileDismissDeckState }) {
  const isProcessing = Boolean(dismissDeck?.isProcessing);

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col p-3"
      >
        <TinderDeckPreviewCard dismissDeck={dismissDeck} />
      </div>
      {isProcessing && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 flex items-center justify-center p-4"
        >
          <div className="inline-flex items-center gap-2.5 rounded-full border border-border bg-card/95 px-5 py-2.5 text-sm font-semibold text-foreground shadow-lg backdrop-blur-xs">
            <Loader2 className="size-4 animate-spin text-destructive" aria-hidden="true" />
            <span>Đang bỏ qua...</span>
          </div>
        </div>
      )}
    </>
  );
}

function useDrawerVisibility<T>(
  open: boolean,
  item: T | null,
  panelRef: React.RefObject<HTMLDivElement | null>
) {
  const [renderedItem, setRenderedItem] = useState<T | null>(open ? item : null);
  const [isVisible, setIsVisible] = useState(false);

  const isActive = open && item !== null;
  const hasRenderedItem = renderedItem !== null;

  if (isActive && renderedItem !== item) {
    setRenderedItem(item);
  }
  if (!isActive && isVisible) {
    setIsVisible(false);
  }

  useEffect(() => {
    if (isActive) {
      if (!prefersReducedMotion() && panelRef.current) {
        panelRef.current.getBoundingClientRect();
      }
      const frame = window.requestAnimationFrame(() => {
        setIsVisible(true);
      });
      return () => {
        window.cancelAnimationFrame(frame);
      };
    }

    if (!hasRenderedItem) return;

    const delay = prefersReducedMotion() ? 0 : DRAWER_EXIT_MS;
    const timer = window.setTimeout(() => {
      setIsVisible(false);
      setRenderedItem(null);
    }, delay);

    return () => {
      window.clearTimeout(timer);
    };
  }, [hasRenderedItem, isActive, panelRef]);

  return { renderedItem, isActive, showPanel: isActive && isVisible };
}

/** Swipe-right dismissible drawer hosting a news post on narrow viewports. */
export function MobileNewsDrawer<T>({
  open,
  item,
  label,
  onClose,
  showDismissDeck = false,
  dismissDeck,
  children,
}: MobileNewsDrawerProps<T>) {
  const isMounted = useMounted();
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const { renderedItem, isActive, showPanel } = useDrawerVisibility(open, item, panelRef);
  const isProcessing = Boolean(dismissDeck?.isProcessing);

  useOverlay(isActive && !isProcessing, onClose);
  useSwipeDrawer(panelRef, scrimRef, isActive && !isProcessing, onClose, "right");

  // Keep the inner reader tree memoized across the `isVisible` flip so opening/closing
  // animations never pay a synchronous React reconciliation cost on frame 1
  const drawerContent = useMemo(
    () => (renderedItem ? children(renderedItem) : null),
    [children, renderedItem]
  );

  if (!isMounted || !renderedItem) return null;

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-50 xl:hidden",
        !isActive && "pointer-events-none"
      )}
      aria-hidden={!isActive || undefined}
    >
      <div
        ref={scrimRef}
        className={cn(
          "absolute inset-0 bg-black/35 backdrop-blur-[0.125rem] transition-opacity ease-out motion-reduce:transition-none",
          showPanel ? "opacity-100 duration-[220ms]" : "opacity-0 duration-[180ms]"
        )}
        onClick={isActive && !isProcessing ? onClose : undefined}
      />
      <div
        ref={panelRef}
        data-swipe-drawer="true"
        data-tinder-stage={showDismissDeck ? "true" : undefined}
        data-tinder-processing={isProcessing ? "true" : undefined}
        role={isActive ? "dialog" : undefined}
        aria-modal={isActive ? "true" : undefined}
        aria-label={isActive ? label(renderedItem) : undefined}
        className={cn(
          // Portaled to <body>, outside the News layout's `roadmap-theme`; apply it to the panel (not the backdrop wrapper, which would paint an opaque background over the list)
          "roadmap-theme absolute inset-y-0 right-0 flex h-full w-full touch-pan-y flex-col border-l border-border text-foreground shadow-2xl will-change-transform [contain:layout_style] transition-transform ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none md:max-w-3xl",
          showDismissDeck ? "overflow-hidden bg-muted/90" : "bg-background",
          showPanel ? "translate-x-0 duration-[240ms]" : "translate-x-full duration-[200ms]"
        )}
      >
        {showDismissDeck && <TinderDeckUnderlay dismissDeck={dismissDeck} />}
        {drawerContent}
      </div>
    </div>,
    document.body
  );
}
