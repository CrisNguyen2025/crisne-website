"use client";

import { useCallback, useEffect, useRef } from "react";

const MOBILE_QUERY = "(max-width: 767px)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
/** Distance in px before a drag counts as horizontal (a short wobble stays a scroll) */
const COMMIT_PX = 10;
/** Share of the panel width that must be dragged to close on release */
const CLOSE_RATIO = 0.28;
/** Release speed in px/ms that closes the drawer even when it is short of the ratio */
const CLOSE_VELOCITY = 0.42;
/** Flicking sharply back toward open cancels dismiss even past CLOSE_RATIO */
const REOPEN_VELOCITY = -0.25;
const CLOSE_MIN_FLICK_PX = 40;
const ENTER_MS = 300;
const CLOSE_MIN_MS = 130;
const CLOSE_MAX_MS = 240;
const SNAP_MIN_MS = 150;
const SNAP_MAX_MS = 210;
const SHEET_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

export interface DrawerMotionOptions {
  /** Animate the mobile panel sliding in from the right via pure GPU transition (no keyframe clash). */
  animateEnter?: boolean;
  /** True while the drawer is open (distinct from `enabled` so closing a sub-modal doesn't replay enter). */
  isOpen?: boolean;
}

function isMobile(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(MOBILE_QUERY).matches
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}

/** True when the touch started inside something that scrolls sideways (table, code block), a field, or a no-swipe zone */
function startsInHorizontalScroller(target: EventTarget | null, panel: HTMLElement): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== panel) {
    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLElement && el.isContentEditable) ||
      el.hasAttribute("data-no-swipe")
    ) {
      return true;
    }
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}

function blurActiveMobileField() {
  if (
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement &&
    (document.activeElement instanceof HTMLInputElement ||
      document.activeElement instanceof HTMLTextAreaElement ||
      document.activeElement.isContentEditable)
  ) {
    document.activeElement.blur();
  }
}

/**
 * Mobile drawer motion for the chat panel:
 * - Pure GPU CSS transition on enter/exit (100% opaque slide, iOS sheet curve, interruptible)
 * - 1:1 swipe-right-to-close with cached width (zero forced layout reads during touchmove)
 * - Velocity-scaled exit duration, reopen-flick protection, and double-close guard.
 *
 * Desktop (>= 768px) gets no gesture and `close` runs `done` straight away.
 */
export function useDrawerMotion(
  panelRef: React.RefObject<HTMLElement | null>,
  scrimRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onSwipeClose: () => void,
  options?: DrawerMotionOptions
) {
  const animateEnter = Boolean(options?.animateEnter);
  const isOpen = options?.isOpen ?? enabled;
  const onSwipeCloseRef = useRef(onSwipeClose);
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef(0);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    onSwipeCloseRef.current = onSwipeClose;
  });

  useEffect(() => {
    if (enabled) {
      isClosingRef.current = false;
    }
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = 0;
      }
      isClosingRef.current = false;
    };
  }, [enabled]);

  const finishClose = useCallback(
    (done: () => void, durationMs: number) => {
      if (isClosingRef.current) return;
      const panel = panelRef.current;
      const scrim = scrimRef.current;
      if (!panel || !isMobile() || prefersReducedMotion()) {
        done();
        return;
      }
      isClosingRef.current = true;
      blurActiveMobileField();
      panel.style.transition = `transform ${durationMs}ms ${SHEET_EASING}`;
      panel.style.transform = "translateX(100%)";
      if (scrim) {
        scrim.style.transition = `opacity ${durationMs}ms ease-out`;
        scrim.style.opacity = "0";
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = 0;
        isClosingRef.current = false;
        done();
      }, durationMs);
    },
    [panelRef, scrimRef]
  );

  const close = useCallback(
    (done: () => void) => {
      finishClose(done, CLOSE_MAX_MS);
    },
    [finishClose]
  );

  // Smooth 100%-opaque GPU enter slide on mobile when `isOpen` flips true
  // (decoupled from `enabled` so opening/closing an internal modal never replays enter)
  useEffect(() => {
    const panel = panelRef.current;
    if (!animateEnter || !isOpen || !panel || !isMobile() || prefersReducedMotion()) return;

    const scrim = scrimRef.current;
    let enterRaf = 0;
    let settleTimer = 0;

    const clearInline = () => {
      if (isDraggingRef.current || isClosingRef.current) return;
      panel.style.transition = "";
      panel.style.transform = "";
      if (scrimRef.current) {
        scrimRef.current.style.transition = "";
        scrimRef.current.style.opacity = "";
      }
    };

    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.target === panel && e.propertyName === "transform") {
        if (settleTimer) {
          window.clearTimeout(settleTimer);
          settleTimer = 0;
        }
        panel.removeEventListener("transitionend", onTransitionEnd);
        clearInline();
      }
    };

    panel.style.transition = "none";
    panel.style.transform = "translateX(100%)";
    if (scrim) {
      scrim.style.transition = "none";
      scrim.style.opacity = "0";
    }
    // Single layout flush so off-screen transform commits before the transition begins
    panel.getBoundingClientRect();

    enterRaf = window.requestAnimationFrame(() => {
      enterRaf = 0;
      if (isDraggingRef.current || isClosingRef.current) return;
      panel.style.transition = `transform ${ENTER_MS}ms ${SHEET_EASING}`;
      panel.style.transform = "translateX(0px)";
      if (scrimRef.current) {
        scrimRef.current.style.transition = `opacity ${Math.round(ENTER_MS * 0.8)}ms ease-out`;
        scrimRef.current.style.opacity = "1";
      }
      panel.addEventListener("transitionend", onTransitionEnd);
      settleTimer = window.setTimeout(() => {
        settleTimer = 0;
        panel.removeEventListener("transitionend", onTransitionEnd);
        clearInline();
      }, ENTER_MS + 32);
    });

    return () => {
      if (enterRaf) window.cancelAnimationFrame(enterRaf);
      if (settleTimer) window.clearTimeout(settleTimer);
      panel.removeEventListener("transitionend", onTransitionEnd);
    };
  }, [animateEnter, isOpen, panelRef, scrimRef]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!enabled || !panel) return;

    let startX = 0;
    let startY = 0;
    let startT = 0;
    let prevSampleX = 0;
    let prevSampleT = 0;
    let currSampleX = 0;
    let currSampleT = 0;
    let mode: "idle" | "pending" | "drag" | "ignore" = "idle";
    let dragX = 0;
    let panelWidth = 0;
    let settleTimer = 0;
    let settleListener: ((e: TransitionEvent) => void) | null = null;

    const clearInlineMotion = () => {
      panel.style.transition = "";
      panel.style.transform = "";
      if (scrimRef.current) {
        scrimRef.current.style.transition = "";
        scrimRef.current.style.opacity = "";
      }
    };

    const cancelSettle = () => {
      if (settleTimer) {
        window.clearTimeout(settleTimer);
        settleTimer = 0;
      }
      if (settleListener) {
        panel.removeEventListener("transitionend", settleListener);
        settleListener = null;
      }
    };

    const scheduleSettleCleanup = (durationMs: number) => {
      cancelSettle();
      const cleanup = () => {
        cancelSettle();
        if (mode === "idle" && !isClosingRef.current) {
          clearInlineMotion();
        }
      };
      settleListener = (e: TransitionEvent) => {
        if (e.target === panel && e.propertyName === "transform") {
          cleanup();
        }
      };
      panel.addEventListener("transitionend", settleListener);
      settleTimer = window.setTimeout(cleanup, durationMs + 32);
    };

    const measureWidth = () => {
      panelWidth = panel.getBoundingClientRect().width || window.innerWidth || 1;
      return panelWidth;
    };

    const getWidth = () => panelWidth || measureWidth();

    const setDrag = (x: number) => {
      panel.style.transition = "none";
      panel.style.transform = `translateX(${x}px)`;
      if (scrimRef.current) {
        scrimRef.current.style.transition = "none";
        // Scrim opacity decreases smoothly from 1 to 0 as panel is pulled right to reveal the page
        scrimRef.current.style.opacity = String(Math.max(0, Math.min(1, 1 - x / getWidth())));
      }
    };

    const snapBack = () => {
      const progress = Math.min(1, dragX / getWidth());
      const durationMs = Math.round(SNAP_MIN_MS + (SNAP_MAX_MS - SNAP_MIN_MS) * progress);
      panel.style.transition = `transform ${durationMs}ms ${SHEET_EASING}`;
      panel.style.transform = "translateX(0px)";
      if (scrimRef.current) {
        scrimRef.current.style.transition = `opacity ${durationMs}ms ease-out`;
        scrimRef.current.style.opacity = "1";
      }
      scheduleSettleCleanup(durationMs);
    };

    const onStart = (e: TouchEvent) => {
      if (isClosingRef.current || !isMobile() || e.touches.length !== 1) {
        mode = "ignore";
        return;
      }
      if (startsInHorizontalScroller(e.target, panel)) {
        mode = "ignore";
        return;
      }
      cancelSettle();
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      startT = performance.now();
      prevSampleX = startX;
      prevSampleT = startT;
      currSampleX = startX;
      currSampleT = startT;
      dragX = 0;
      // Measure once at gesture start — zero layout reads during touchmove
      measureWidth();
      mode = "pending";
    };

    const onMove = (e: TouchEvent) => {
      if (mode === "idle" || mode === "ignore") return;
      const t = e.touches[0];
      if (!t) return;
      const now = performance.now();
      if (now - currSampleT >= 16) {
        prevSampleX = currSampleX;
        prevSampleT = currSampleT;
        currSampleX = t.clientX;
        currSampleT = now;
      }

      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (mode === "pending") {
        if (Math.abs(dx) < COMMIT_PX && Math.abs(dy) < COMMIT_PX) return;
        // Tolerate natural diagonal thumb arc (~41deg) while keeping vertical message scrolls untouched
        mode = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.15 ? "drag" : "ignore";
        if (mode === "ignore") return;
      }

      // Taking over the gesture: keep the browser from scrolling the page underneath
      if (e.cancelable) e.preventDefault();
      isDraggingRef.current = true;
      dragX = Math.max(0, dx - COMMIT_PX);
      setDrag(dragX);
    };

    const onEnd = () => {
      isDraggingRef.current = false;
      if (mode !== "drag") {
        mode = "idle";
        return;
      }
      const now = performance.now();
      const totalDt = now - startT;
      let velocity = 0;
      if (now - currSampleT <= 80 && totalDt > 0) {
        const sampleDt = currSampleT - prevSampleT;
        const instantaneous = sampleDt > 0 ? (currSampleX - prevSampleX) / sampleDt : 0;
        velocity =
          instantaneous < REOPEN_VELOCITY
            ? instantaneous
            : Math.max(instantaneous, dragX / totalDt);
      }

      mode = "idle";
      const w = getWidth();
      const shouldClose =
        velocity >= REOPEN_VELOCITY &&
        (dragX > w * CLOSE_RATIO || (velocity > CLOSE_VELOCITY && dragX > CLOSE_MIN_FLICK_PX));

      if (shouldClose) {
        const remainingRatio = Math.max(0, 1 - dragX / w);
        const velocityBoost = Math.min(0.45, Math.max(0, velocity - CLOSE_VELOCITY) * 0.25);
        const durationMs = Math.round(
          CLOSE_MIN_MS + (CLOSE_MAX_MS - CLOSE_MIN_MS) * remainingRatio * (1 - velocityBoost)
        );
        finishClose(() => onSwipeCloseRef.current(), durationMs);
      } else {
        snapBack();
      }
    };

    panel.addEventListener("touchstart", onStart, { passive: true });
    panel.addEventListener("touchmove", onMove, { passive: false });
    panel.addEventListener("touchend", onEnd);
    panel.addEventListener("touchcancel", onEnd);
    return () => {
      isDraggingRef.current = false;
      cancelSettle();
      panel.removeEventListener("touchstart", onStart);
      panel.removeEventListener("touchmove", onMove);
      panel.removeEventListener("touchend", onEnd);
      panel.removeEventListener("touchcancel", onEnd);
      if (!isClosingRef.current) {
        clearInlineMotion();
      }
    };
  }, [enabled, panelRef, scrimRef, finishClose]);

  return { close };
}
