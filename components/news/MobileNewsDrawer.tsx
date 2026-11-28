"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMounted, useOverlay } from "@/components/ui/dialog";
import { useSwipeDrawer } from "@/hooks/use-swipe-drawer";
import { cn, prefersReducedMotion } from "@/lib/utils";

const DRAWER_EXIT_MS = 220;

interface MobileNewsDrawerProps<T> {
  open: boolean;
  item: T | null;
  label: (item: T) => string;
  onClose: () => void;
  /** Render the subtle Tinder dismiss deck underlay behind the reader card on left swipes. */
  showDismissDeck?: boolean;
  children: (item: T) => React.ReactNode;
}

function TinderDeckUnderlay() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-end pr-3.5 text-xs font-medium text-muted-foreground"
    >
      <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-background/90 px-2.5 py-1 shadow-2xs">
        ← Bỏ qua · Tiếp
      </span>
    </div>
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
  children,
}: MobileNewsDrawerProps<T>) {
  const isMounted = useMounted();
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const { renderedItem, isActive, showPanel } = useDrawerVisibility(open, item, panelRef);

  useOverlay(isActive, onClose);
  useSwipeDrawer(panelRef, scrimRef, isActive, onClose, "right");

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
        onClick={isActive ? onClose : undefined}
      />
      <div
        ref={panelRef}
        data-swipe-drawer="true"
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
        {showDismissDeck && <TinderDeckUnderlay />}
        {drawerContent}
      </div>
    </div>,
    document.body
  );
}
