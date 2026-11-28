"use client";

import { type ReactNode, type RefObject, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cn, prefersReducedMotion } from "@/lib/utils";
import { useBottomSheetDrag } from "@/hooks/use-bottom-sheet-drag";
import { useSwipeDrawer } from "@/hooks/use-swipe-drawer";
import { useMounted, useOverlay } from "./dialog";

type SheetSide = "right" | "left" | "bottom";

const SHEET_EXIT_MS = 190;

const SIDE_POSITION_CLASSES: Record<SheetSide, string> = {
  right: "inset-y-0 right-0 h-full w-full max-w-xl border-l",
  left: "inset-y-0 left-0 h-full w-full max-w-sm border-r",
  bottom:
    "inset-x-0 bottom-0 mx-auto max-h-[90dvh] w-full rounded-t-2xl border-t border-border/80 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:max-w-lg",
};

const MOBILE_BOTTOM_RESPONSIVE_CLASSES: Record<"right" | "left", string> = {
  right:
    "inset-x-0 bottom-0 max-h-[90dvh] w-full rounded-t-2xl border-t pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:h-full sm:max-h-none sm:max-w-xl sm:rounded-none sm:border-t-0 sm:border-l sm:pb-0 sm:pt-0",
  left:
    "inset-x-0 bottom-0 max-h-[90dvh] w-full rounded-t-2xl border-t pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:inset-y-0 sm:left-0 sm:h-full sm:max-h-none sm:max-w-sm sm:rounded-none sm:border-t-0 sm:border-r sm:pb-0 sm:pt-0",
};

const SIDE_CLOSED_TRANSFORM: Record<SheetSide, string> = {
  right: "translate-x-full",
  left: "-translate-x-full",
  bottom: "translate-y-full",
};

const MOBILE_BOTTOM_CLOSED_TRANSFORM: Record<"right" | "left", string> = {
  right: "translate-y-full sm:translate-y-0 sm:translate-x-full",
  left: "translate-y-full sm:translate-y-0 sm:-translate-x-full",
};

const EXPANDED_BOTTOM_CLASS =
  "h-dvh max-h-dvh rounded-none border-t-0 pt-[env(safe-area-inset-top)]";
const EXPANDED_RESPONSIVE_BOTTOM_CLASS =
  "h-dvh max-h-dvh rounded-none border-t-0 pt-[env(safe-area-inset-top)] sm:h-full sm:max-h-none sm:pt-0";

function resolveSheetLayout(
  side: SheetSide,
  mobileSide: "bottom" | undefined,
  isExpanded: boolean
) {
  const isResponsiveBottom = mobileSide === "bottom" && side !== "bottom";
  const hasBottomSheet = side === "bottom" || isResponsiveBottom;
  const positionClass = isResponsiveBottom
    ? MOBILE_BOTTOM_RESPONSIVE_CLASSES[side]
    : SIDE_POSITION_CLASSES[side];
  const closedTransformClass = isResponsiveBottom
    ? MOBILE_BOTTOM_CLOSED_TRANSFORM[side]
    : SIDE_CLOSED_TRANSFORM[side];

  let expandedSurfaceClass = "";
  if (hasBottomSheet && isExpanded) {
    expandedSurfaceClass =
      side === "bottom" ? EXPANDED_BOTTOM_CLASS : EXPANDED_RESPONSIVE_BOTTOM_CLASS;
  }

  return { hasBottomSheet, positionClass, closedTransformClass, expandedSurfaceClass };
}

function SheetGrabberHandle({ side }: { side: SheetSide }) {
  return (
    <div
      data-sheet-handle=""
      className={cn(
        "flex w-full shrink-0 touch-none select-none items-center justify-center pt-2.5 pb-1",
        side !== "bottom" && "sm:hidden"
      )}
      aria-hidden="true"
    >
      <span className="h-1 w-9 rounded-full bg-muted-foreground/30" />
    </div>
  );
}

interface SheetProps {
  open: boolean;
  onClose: () => void;
  onAfterClose?: () => void;
  side?: SheetSide;
  /** Render as a 2-detent drag-to-dismiss bottom sheet on mobile phones (< 640px). */
  mobileSide?: "bottom";
  children: ReactNode;
  className?: string;
  label: string;
  /** Touch: drag the panel back toward its edge to close (left/right sides only). */
  swipeToClose?: boolean;
}

function useSheetVisibility(
  open: boolean,
  panelRef: RefObject<HTMLDivElement | null>,
  onAfterClose?: () => void
) {
  const [shouldRender, setShouldRender] = useState(open);
  const [isVisible, setIsVisible] = useState(false);

  if (open && !shouldRender) {
    setShouldRender(true);
  }
  if (!open && isVisible) {
    setIsVisible(false);
  }

  useEffect(() => {
    if (open) {
      panelRef.current?.getBoundingClientRect();
      const frame = window.requestAnimationFrame(() => setIsVisible(true));
      return () => window.cancelAnimationFrame(frame);
    }

    if (!shouldRender) return;

    const delay = prefersReducedMotion() ? 0 : SHEET_EXIT_MS;
    const timer = window.setTimeout(() => {
      setIsVisible(false);
      setShouldRender(false);
      onAfterClose?.();
    }, delay);

    return () => window.clearTimeout(timer);
  }, [open, shouldRender, onAfterClose, panelRef]);

  return { shouldRender, showPanel: open && isVisible };
}

export function Sheet({
  open,
  onClose,
  onAfterClose,
  side = "right",
  mobileSide,
  children,
  className,
  label,
  swipeToClose = false,
}: SheetProps) {
  const isMounted = useMounted();
  const hasBottomSheet = side === "bottom" || mobileSide === "bottom";
  const { isExpanded, sheetRef: panelRef, backdropRef: scrimRef, sheetTouchHandlers } =
    useBottomSheetDrag({
      open: hasBottomSheet && open,
      onClose,
    });
  const { shouldRender, showPanel } = useSheetVisibility(open, panelRef, onAfterClose);

  useOverlay(open, onClose);
  useSwipeDrawer(
    panelRef,
    scrimRef,
    swipeToClose && !hasBottomSheet && showPanel,
    onClose,
    side === "left" ? "left" : "right"
  );

  if (!shouldRender || !isMounted) return null;

  const { positionClass, closedTransformClass, expandedSurfaceClass } = resolveSheetLayout(
    side,
    mobileSide,
    isExpanded
  );

  return createPortal(
    <div
      className={cn("fixed inset-0 z-[90]", !open && "pointer-events-none")}
      aria-hidden={!open || undefined}
    >
      <div
        ref={scrimRef}
        className={cn(
          "absolute inset-0 bg-black/35 md:backdrop-blur-[0.125rem] transition-opacity ease-out motion-reduce:transition-none",
          showPanel ? "opacity-100 duration-[220ms]" : "opacity-0 duration-[170ms]"
        )}
        onClick={open ? onClose : undefined}
      />
      <div
        ref={panelRef}
        role={open ? "dialog" : undefined}
        aria-modal={open ? "true" : undefined}
        aria-label={open ? label : undefined}
        {...(hasBottomSheet ? sheetTouchHandlers : {})}
        className={cn(
          "absolute flex flex-col border-border bg-card text-card-foreground shadow-2xl will-change-transform [contain:layout_style] transition-[transform,height,max-height,border-radius] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
          positionClass,
          expandedSurfaceClass,
          showPanel
            ? "translate-x-0 translate-y-0 duration-[240ms]"
            : cn(closedTransformClass, "duration-[190ms]"),
          className
        )}
      >
        {hasBottomSheet && <SheetGrabberHandle side={side} />}
        {children}
      </div>
    </div>,
    document.body
  );
}
