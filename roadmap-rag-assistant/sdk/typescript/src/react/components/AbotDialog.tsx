import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { getWidgetThemeVars, useHostDarkMode } from "../tokens";

export type AbotDialogSize = "sm" | "md" | "lg";
export type AbotDialogVariant = "dialog" | "sheet";

const DIALOG_CLOSE_DURATION_MS = 180;
const SHEET_DISMISS_OFFSET_PX = 88;
const SHEET_DISMISS_VELOCITY_PX_MS = 0.45;

/**
 * Responsive dialog bounds matched to each option's content density across phone,
 * tablet, and desktop viewports while leaving visible backdrop margin on every edge.
 */
const SIZE_CLASSES: Record<AbotDialogSize, string> = {
  sm: "max-w-[calc(100vw-1.5rem)] max-h-[85dvh] sm:max-w-[27rem] sm:max-h-[min(84dvh,42rem)] md:max-w-[30rem] lg:max-w-[32rem]",
  md: "max-w-[calc(100vw-1.5rem)] max-h-[82dvh] sm:max-w-[31rem] sm:max-h-[min(82dvh,42rem)] md:max-w-[35rem] lg:max-w-[38rem]",
  lg: "max-w-[calc(100vw-1.5rem)] max-h-[88dvh] sm:max-w-[35rem] sm:max-h-[min(86dvh,46rem)] md:max-w-[42rem] lg:max-w-[46rem]",
};

/**
 * Responsive Bottom Sheet bounds: full-width flush at bottom on phone, centered docked width on desktop.
 */
const SHEET_SIZE_CLASSES: Record<AbotDialogSize, string> = {
  sm: "max-w-full max-h-[82dvh] sm:max-w-[30rem] sm:max-h-[min(82dvh,42rem)] lg:max-w-[32rem]",
  md: "max-w-full max-h-[85dvh] sm:max-w-[35rem] sm:max-h-[min(84dvh,42rem)] lg:max-w-[38rem]",
  lg: "max-w-full max-h-[88dvh] sm:max-w-[42rem] sm:max-h-[min(86dvh,46rem)] lg:max-w-[46rem]",
};

const AbotDialogCloseContext = createContext<(() => void) | null>(null);

export function useAbotDialogClose(fallbackClose: () => void): () => void {
  const closeFromDialog = useContext(AbotDialogCloseContext);
  return closeFromDialog ?? fallbackClose;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function canScrollDirection(el: HTMLElement, deltaX: number, deltaY: number): boolean {
  const style = window.getComputedStyle(el);
  if (Math.abs(deltaY) >= Math.abs(deltaX)) {
    const scrollableY =
      (style.overflowY === "auto" || style.overflowY === "scroll") &&
      el.scrollHeight > el.clientHeight + 1;
    if (!scrollableY) return false;
    if (deltaY < 0) return el.scrollTop > 0;
    if (deltaY > 0) return el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    return false;
  }
  const scrollableX =
    (style.overflowX === "auto" || style.overflowX === "scroll") &&
    el.scrollWidth > el.clientWidth + 1;
  if (!scrollableX) return false;
  if (deltaX < 0) return el.scrollLeft > 0;
  if (deltaX > 0) return el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
  return false;
}

function hasScrollableDialogAncestor(
  target: EventTarget | null,
  dialogEl: HTMLElement | null,
  deltaX: number,
  deltaY: number
): boolean {
  if (!(target instanceof Element) || !dialogEl || !dialogEl.contains(target)) {
    return false;
  }
  let current: HTMLElement | null =
    target instanceof HTMLElement ? target : target.parentElement;
  while (current) {
    if (canScrollDirection(current, deltaX, deltaY)) {
      return true;
    }
    if (current === dialogEl) break;
    current = current.parentElement;
  }
  return false;
}

export interface AbotDialogProps {
  label: string;
  size?: AbotDialogSize;
  variant?: AbotDialogVariant;
  zIndex?: number;
  onClose: () => void;
  /** Return true when Escape was handled internally (e.g. cancelling inline delete confirm). */
  onEscape?: () => boolean;
  panelClassName?: string;
  children: React.ReactNode;
}

export function AbotDialog({
  label,
  size = "md",
  variant = "dialog",
  zIndex = 120,
  onClose,
  onEscape,
  panelClassName = "",
  children,
}: AbotDialogProps) {
  const isSheet = variant === "sheet";
  const [isClosing, setIsClosing] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const lastTouchRef = useRef<{ x: number; y: number } | null>(null);
  const sheetDragRef = useRef<{
    startY: number;
    lastY: number;
    lastTime: number;
    velocity: number;
    offsetY: number;
    pointerId: number | null;
  } | null>(null);
  const onCloseRef = useRef(onClose);
  const onEscapeRef = useRef(onEscape);

  useEffect(() => {
    onCloseRef.current = onClose;
    onEscapeRef.current = onEscape;
  });

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const applySheetDragStyle = useCallback((offsetY: number, transition = "none") => {
    const dialogEl = dialogRef.current;
    if (dialogEl) {
      dialogEl.style.transition = transition;
      dialogEl.style.transform = offsetY > 0 ? `translate3d(0, ${offsetY}px, 0)` : "";
    }
    const backdropEl = backdropRef.current;
    if (backdropEl) {
      backdropEl.style.transition = transition === "none" ? "none" : "";
      backdropEl.style.opacity =
        offsetY > 0 ? String(Math.max(0.25, 1 - offsetY / 360)) : "";
    }
  }, []);

  const requestClose = useCallback(() => {
    if (isClosing) return;
    sheetDragRef.current = null;
    if (prefersReducedMotion()) {
      applySheetDragStyle(0, "");
      onCloseRef.current();
      return;
    }
    if (dialogRef.current) {
      dialogRef.current.style.transition = "";
      dialogRef.current.style.transform = "";
    }
    if (backdropRef.current) {
      backdropRef.current.style.transition = "";
      backdropRef.current.style.opacity = "";
    }
    setIsClosing(true);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      onCloseRef.current();
    }, DIALOG_CLOSE_DURATION_MS);
  }, [applySheetDragStyle, isClosing]);

  const startSheetDrag = useCallback((clientY: number, pointerId: number | null) => {
    sheetDragRef.current = {
      startY: clientY,
      lastY: clientY,
      lastTime: performance.now(),
      velocity: 0,
      offsetY: 0,
      pointerId,
    };
  }, []);

  const moveSheetDrag = useCallback(
    (clientY: number) => {
      const drag = sheetDragRef.current;
      if (!drag) return;
      const now = performance.now();
      const dt = Math.max(1, now - drag.lastTime);
      drag.velocity = (clientY - drag.lastY) / dt;
      drag.lastY = clientY;
      drag.lastTime = now;
      drag.offsetY = Math.max(0, clientY - drag.startY);
      applySheetDragStyle(drag.offsetY, "none");
    },
    [applySheetDragStyle]
  );

  const endSheetDrag = useCallback(() => {
    const drag = sheetDragRef.current;
    if (!drag) return;
    sheetDragRef.current = null;
    const shouldDismiss =
      drag.offsetY >= SHEET_DISMISS_OFFSET_PX ||
      (drag.offsetY > 18 && drag.velocity >= SHEET_DISMISS_VELOCITY_PX_MS);
    if (shouldDismiss) {
      requestClose();
      return;
    }
    applySheetDragStyle(0, "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)");
  }, [applySheetDragStyle, requestClose]);

  // Capture Escape first so only this modal closes, leaving the Abot chat panel open.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      if (onEscapeRef.current?.()) {
        return;
      }
      requestClose();
    };
    document.addEventListener("keydown", handleKey, true);
    return () => document.removeEventListener("keydown", handleKey, true);
  }, [requestClose]);

  // Prevent wheel/touch scrolling on the backdrop from moving the host page underneath,
  // and allow pulling down a Bottom Sheet when inner scrollables are at top.
  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl) return;

    const onWheel = (event: WheelEvent) => {
      if (!hasScrollableDialogAncestor(event.target, dialogRef.current, event.deltaX, event.deltaY)) {
        event.preventDefault();
      }
    };

    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      lastTouchRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
      if (!isSheet || !touch || !(event.target instanceof Element)) return;
      if (event.target.closest("[data-abot-sheet-handle]")) return;
      if (
        dialogRef.current?.contains(event.target) &&
        !hasScrollableDialogAncestor(event.target, dialogRef.current, 0, -1)
      ) {
        startSheetDrag(touch.clientY, null);
      }
    };

    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || !lastTouchRef.current) return;
      const deltaX = lastTouchRef.current.x - touch.clientX;
      const deltaY = lastTouchRef.current.y - touch.clientY;
      lastTouchRef.current = { x: touch.clientX, y: touch.clientY };

      const drag = sheetDragRef.current;
      if (isSheet && drag && drag.pointerId === null) {
        const pulledDown = touch.clientY - drag.startY;
        if (pulledDown > 6 || drag.offsetY > 0) {
          moveSheetDrag(touch.clientY);
          if (event.cancelable) event.preventDefault();
          return;
        }
      }

      if (!hasScrollableDialogAncestor(event.target, dialogRef.current, deltaX, deltaY)) {
        if (event.cancelable) event.preventDefault();
      }
    };

    const onTouchEnd = () => {
      lastTouchRef.current = null;
      if (isSheet && sheetDragRef.current && sheetDragRef.current.pointerId === null) {
        endSheetDrag();
      }
    };

    rootEl.addEventListener("wheel", onWheel, { passive: false });
    rootEl.addEventListener("touchstart", onTouchStart, { passive: true });
    rootEl.addEventListener("touchmove", onTouchMove, { passive: false });
    rootEl.addEventListener("touchend", onTouchEnd, { passive: true });
    rootEl.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      rootEl.removeEventListener("wheel", onWheel);
      rootEl.removeEventListener("touchstart", onTouchStart);
      rootEl.removeEventListener("touchmove", onTouchMove);
      rootEl.removeEventListener("touchend", onTouchEnd);
      rootEl.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [endSheetDrag, isSheet, moveSheetDrag, startSheetDrag]);

  const handleGrabberPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSheet) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    startSheetDrag(e.clientY, e.pointerId);
  };

  const handleGrabberPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sheetDragRef.current;
    if (!isSheet || !drag || drag.pointerId !== e.pointerId) return;
    moveSheetDrag(e.clientY);
  };

  const handleGrabberPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sheetDragRef.current;
    if (!isSheet || !drag || drag.pointerId !== e.pointerId) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    endSheetDrag();
  };

  const containerAlignClass = isSheet
    ? "items-end justify-center px-0 pt-10 pb-0 sm:px-4 sm:pt-12"
    : "items-center justify-center p-3 sm:p-5 md:p-6";
  const isHostDark = useHostDarkMode();
  const widgetThemeVars = getWidgetThemeVars(isHostDark);

  let panelLayoutClass: string;
  if (isSheet) {
    const sheetStateClass = isClosing
      ? "translate-y-full opacity-0"
      : "translate-y-0 opacity-100 animate-in fade-in slide-in-from-bottom-8 duration-200";
    panelLayoutClass = `rounded-t-2xl rounded-b-none border-b-0 pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_40px_rgba(31,30,28,0.16),0_-2px_12px_rgba(31,30,28,0.06)] transition-[transform,opacity] duration-200 ease-out ${SHEET_SIZE_CLASSES[size]} ${sheetStateClass}`;
  } else {
    const dialogStateClass = isClosing
      ? "scale-95 opacity-0"
      : "scale-100 opacity-100 animate-in fade-in zoom-in-95 duration-200";
    panelLayoutClass = `rounded-2xl shadow-[0_20px_50px_rgba(31,30,28,0.18),0_4px_16px_rgba(31,30,28,0.08)] transition-[transform,opacity] duration-150 ease-out ${SIZE_CLASSES[size]} ${dialogStateClass}`;
  }

  const content = (
    <AbotDialogCloseContext.Provider value={requestClose}>
      <div
        ref={rootRef}
        data-abot-modal-root=""
        style={{ ...widgetThemeVars, zIndex }}
        onClick={requestClose}
        className={`fixed inset-0 flex font-sans overscroll-none ${containerAlignClass} ${
          isClosing ? "pointer-events-none" : ""
        }`}
      >
        <div
          ref={backdropRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-150 ease-out motion-reduce:transition-none ${
            isClosing ? "opacity-0" : "animate-in fade-in duration-150 opacity-100"
          }`}
        />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onClick={(e) => e.stopPropagation()}
          className={`relative z-10 flex w-full flex-col overflow-hidden border border-[var(--abot-border)] bg-[var(--abot-bg)] text-[var(--abot-text)] motion-reduce:transition-none ${panelLayoutClass} ${panelClassName}`}
        >
          {isSheet && (
            <div
              data-abot-sheet-handle=""
              onPointerDown={handleGrabberPointerDown}
              onPointerMove={handleGrabberPointerMove}
              onPointerUp={handleGrabberPointerEnd}
              onPointerCancel={handleGrabberPointerEnd}
              className="flex shrink-0 touch-none select-none items-center justify-center pt-2 pb-0.5 cursor-grab active:cursor-grabbing"
            >
              <span className="h-1 w-9 rounded-full bg-[#D9D6CE]" aria-hidden="true" />
            </div>
          )}
          {children}
        </div>
      </div>
    </AbotDialogCloseContext.Provider>
  );

  const canPortal = typeof document !== "undefined" && Boolean(document.body);
  return canPortal ? createPortal(content, document.body) : content;
}
