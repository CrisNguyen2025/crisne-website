"use client";

import type React from "react";
import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "@/lib/utils";
import { computeSwipeVelocity, shouldIgnoreSwipeStart } from "./use-swipe-drawer";

const EDGE_TOLERANCE_PX = 4;
const COMMIT_PX = 6;
const VERTICAL_RATIO = 1.25;
const COMMIT_RATIO = 0.16;
const MIN_TRIGGER_PX = 72;
const FLICK_MIN_PX = 24;
const FLICK_VELOCITY = 0.32;
const CANCEL_VELOCITY = -0.22;
const MIN_EXIT_MS = 140;
const MAX_EXIT_MS = 240;
const MIN_SNAP_MS = 140;
const MAX_SNAP_MS = 200;
const RELEASE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

type VerticalDirection = "next" | "prev";

export interface UseVerticalNewsPagerOptions {
  scrollRef: React.RefObject<HTMLElement | null>;
  nextSheetRef: React.RefObject<HTMLElement | null>;
  prevSheetRef: React.RefObject<HTMLElement | null>;
  canNext: boolean;
  canPrev: boolean;
  onNext: () => void;
  onPrev: () => void;
}

function isScrollAtTop(el: HTMLElement): boolean {
  return el.scrollTop <= EDGE_TOLERANCE_PX;
}

function isScrollAtBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= EDGE_TOLERANCE_PX;
}

function measureViewportHeight(scrollEl: HTMLElement): number {
  return scrollEl.clientHeight || window.innerHeight || 720;
}

function clearSheetVisual(sheet: HTMLElement | null) {
  if (!sheet) return;
  sheet.style.transition = "";
  sheet.style.transform = "";
  sheet.style.visibility = "";
  sheet.style.willChange = "";
  sheet.dataset.pullReady = "false";
}

function clearPagerVisuals(
  scrollEl: HTMLElement,
  nextSheet: HTMLElement | null,
  prevSheet: HTMLElement | null
) {
  scrollEl.style.transition = "";
  scrollEl.style.transform = "";
  scrollEl.style.pointerEvents = "";
  scrollEl.style.willChange = "";
  delete scrollEl.dataset.pullNextDragging;
  clearSheetVisual(nextSheet);
  clearSheetVisual(prevSheet);
}

function resolveDragOffsets(
  dir: VerticalDirection,
  clampedY: number,
  viewportHeight: number
): { scrollOffset: number; sheetOffset: number } {
  if (dir === "next") {
    return { scrollOffset: -clampedY, sheetOffset: viewportHeight - clampedY };
  }
  return { scrollOffset: clampedY, sheetOffset: clampedY - viewportHeight };
}

function applyDualSheetDrag(
  scrollEl: HTMLElement,
  sheet: HTMLElement | null,
  dir: VerticalDirection,
  dragY: number,
  viewportHeight: number
): boolean {
  const threshold = Math.max(MIN_TRIGGER_PX, viewportHeight * COMMIT_RATIO);
  const clampedY = Math.max(0, Math.min(viewportHeight, dragY));
  const ready = clampedY >= threshold;
  const { scrollOffset, sheetOffset } = resolveDragOffsets(dir, clampedY, viewportHeight);

  scrollEl.style.transition = "none";
  scrollEl.style.willChange = "transform";
  scrollEl.style.transform = `translate3d(0, ${scrollOffset.toFixed(1)}px, 0)`;
  scrollEl.dataset.pullNextDragging = "true";

  if (sheet) {
    sheet.style.visibility = "visible";
    sheet.style.transition = "none";
    sheet.style.willChange = "transform";
    sheet.style.transform = `translate3d(0, ${sheetOffset.toFixed(1)}px, 0)`;
    sheet.dataset.pullReady = ready ? "true" : "false";
  }

  return ready;
}

function snapDualSheetBack(
  scrollEl: HTMLElement,
  sheet: HTMLElement | null,
  dir: VerticalDirection,
  dragY: number,
  viewportHeight: number,
  onSettled: () => void
): number {
  const reduced = prefersReducedMotion();
  const progress = Math.min(1, dragY / Math.max(1, viewportHeight));
  const durationMs = Math.round(MIN_SNAP_MS + (MAX_SNAP_MS - MIN_SNAP_MS) * progress);
  const sheetRestY = dir === "next" ? viewportHeight : -viewportHeight;

  if (!reduced) scrollEl.getBoundingClientRect();
  scrollEl.style.transition = reduced ? "none" : `transform ${durationMs}ms ${RELEASE_EASING}`;
  scrollEl.style.transform = "translate3d(0, 0, 0)";
  delete scrollEl.dataset.pullNextDragging;

  if (sheet) {
    sheet.style.transition = reduced ? "none" : `transform ${durationMs}ms ${RELEASE_EASING}`;
    sheet.style.transform = `translate3d(0, ${sheetRestY}px, 0)`;
    sheet.dataset.pullReady = "false";
  }

  return window.setTimeout(onSettled, reduced ? 0 : durationMs + 28);
}

function animateDualSheetCommit(
  scrollEl: HTMLElement,
  sheet: HTMLElement | null,
  dir: VerticalDirection,
  dragY: number,
  viewportHeight: number,
  velocity: number,
  onComplete: () => void
): number {
  if (prefersReducedMotion()) {
    clearPagerVisuals(scrollEl, dir === "next" ? sheet : null, dir === "prev" ? sheet : null);
    onComplete();
    return 0;
  }

  const remaining = Math.max(0, viewportHeight - dragY);
  const speedPxPerMs = Math.max(1.5, Math.min(3.5, Math.abs(velocity) * 1.25));
  const durationMs = Math.round(
    Math.max(MIN_EXIT_MS, Math.min(MAX_EXIT_MS, remaining / speedPxPerMs))
  );
  const scrollExitY = dir === "next" ? -viewportHeight : viewportHeight;

  scrollEl.getBoundingClientRect();
  scrollEl.style.transition = `transform ${durationMs}ms ${RELEASE_EASING}`;
  scrollEl.style.transform = `translate3d(0, ${scrollExitY}px, 0)`;
  scrollEl.style.pointerEvents = "none";
  delete scrollEl.dataset.pullNextDragging;

  if (sheet) {
    sheet.style.visibility = "visible";
    sheet.style.transition = `transform ${durationMs}ms ${RELEASE_EASING}`;
    sheet.style.transform = "translate3d(0, 0, 0)";
    sheet.dataset.pullReady = "true";
  }

  return window.setTimeout(onComplete, durationMs);
}

function shouldCommitVerticalSwipe(
  eventType: string,
  dragY: number,
  viewportHeight: number,
  velocity: number
): boolean {
  if (eventType === "touchcancel" || velocity < CANCEL_VELOCITY) return false;
  const threshold = Math.max(MIN_TRIGGER_PX, viewportHeight * COMMIT_RATIO);
  return dragY >= threshold || (dragY >= FLICK_MIN_PX && velocity >= FLICK_VELOCITY);
}

function resolvePendingDirection(
  rawDy: number,
  absDx: number,
  atBottom: boolean,
  atTop: boolean,
  scrollEl: HTMLElement
): VerticalDirection | "pending" | "ignore" {
  const absDy = Math.abs(rawDy);
  if (absDy < COMMIT_PX && absDx < COMMIT_PX) return "pending";
  if (absDy <= absDx * VERTICAL_RATIO) return "ignore";
  if (rawDy < 0 && atBottom && isScrollAtBottom(scrollEl)) return "next";
  if (rawDy > 0 && atTop && isScrollAtTop(scrollEl)) return "prev";
  return "ignore";
}

/**
 * TikTok-style 2-way 1:1 vertical pager gesture at the top/bottom edges of a mobile reader:
 * pull up at the bottom for the next post, pull down at the top for the previous post,
 * tracking both the current article and the adjacent preview sheet 1:1 with zero flash on swap.
 */
export function usePullUpNext({
  scrollRef,
  nextSheetRef,
  prevSheetRef,
  canNext,
  canPrev,
  onNext,
  onPrev,
}: UseVerticalNewsPagerOptions) {
  const callbacksRef = useRef({ onNext, onPrev });

  useEffect(() => {
    callbacksRef.current = { onNext, onPrev };
  });

  useEffect(() => {
    const scrollEl = scrollRef.current;
    const nextSheet = nextSheetRef.current;
    const prevSheet = prevSheetRef.current;
    if ((!canNext && !canPrev) || !scrollEl) return;

    let mode: "idle" | "pending" | "drag" | "ignore" = "idle";
    let dir: VerticalDirection = "next";
    let atTop = false;
    let atBottom = false;
    let committing = false;
    let startX = 0;
    let startY = 0;
    let startT = 0;
    let prevSampleY = 0;
    let prevSampleT = 0;
    let currSampleY = 0;
    let currSampleT = 0;
    let dragY = 0;
    let viewportHeight = 720;
    let wasReady = false;
    let timer = 0;

    const cancelTimer = () => {
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
    };

    const getSheetFor = (targetDir: VerticalDirection): HTMLElement | null =>
      targetDir === "next"
        ? (nextSheetRef.current ?? nextSheet)
        : (prevSheetRef.current ?? prevSheet);

    const onStart = (e: TouchEvent) => {
      cancelTimer();
      atTop = canPrev && isScrollAtTop(scrollEl);
      atBottom = canNext && isScrollAtBottom(scrollEl);
      if (
        committing ||
        e.touches.length !== 1 ||
        shouldIgnoreSwipeStart(e.target, scrollEl) ||
        (!atTop && !atBottom)
      ) {
        mode = "ignore";
        return;
      }
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      startT = performance.now();
      prevSampleY = startY;
      prevSampleT = startT;
      currSampleY = startY;
      currSampleT = startT;
      dragY = 0;
      viewportHeight = measureViewportHeight(scrollEl);
      wasReady = false;
      mode = "pending";
    };

    const onMove = (e: TouchEvent) => {
      if (mode === "idle" || mode === "ignore" || committing) return;
      const t = e.touches[0];
      if (!t) return;

      const now = performance.now();
      if (now - currSampleT >= 16) {
        prevSampleY = currSampleY;
        prevSampleT = currSampleT;
        currSampleY = t.clientY;
        currSampleT = now;
      }

      const rawDy = t.clientY - startY;
      if (mode === "pending") {
        const nextMode = resolvePendingDirection(
          rawDy,
          Math.abs(t.clientX - startX),
          atBottom,
          atTop,
          scrollEl
        );
        if (nextMode === "pending") return;
        if (nextMode === "ignore") {
          mode = "ignore";
          return;
        }
        dir = nextMode;
        mode = "drag";
      }

      if (e.cancelable) e.preventDefault();
      dragY = Math.max(0, (dir === "next" ? -rawDy : rawDy) - COMMIT_PX);
      const ready = applyDualSheetDrag(
        scrollEl,
        getSheetFor(dir),
        dir,
        dragY,
        viewportHeight
      );
      if (ready && !wasReady && typeof navigator !== "undefined") {
        navigator.vibrate?.(6);
      }
      wasReady = ready;
    };

    const onEnd = (e: TouchEvent) => {
      if (mode !== "drag" || committing) {
        mode = "idle";
        return;
      }
      const now = performance.now();
      const velocity = computeSwipeVelocity(
        now,
        startT,
        currSampleT,
        prevSampleT,
        currSampleY,
        prevSampleY,
        dir === "next" ? -1 : 1,
        dragY
      );
      mode = "idle";
      const activeSheet = getSheetFor(dir);
      const committedDir = dir;

      if (shouldCommitVerticalSwipe(e.type, dragY, viewportHeight, velocity)) {
        committing = true;
        cancelTimer();
        timer = animateDualSheetCommit(
          scrollEl,
          activeSheet,
          committedDir,
          dragY,
          viewportHeight,
          velocity,
          () => {
            timer = 0;
            if (committedDir === "next") {
              callbacksRef.current.onNext();
            } else {
              callbacksRef.current.onPrev();
            }
          }
        );
      } else {
        cancelTimer();
        timer = snapDualSheetBack(
          scrollEl,
          activeSheet,
          committedDir,
          dragY,
          viewportHeight,
          () => {
            timer = 0;
            if (mode === "idle" && !committing) {
              clearPagerVisuals(
                scrollEl,
                nextSheetRef.current ?? nextSheet,
                prevSheetRef.current ?? prevSheet
              );
            }
          }
        );
      }
    };

    scrollEl.addEventListener("touchstart", onStart, { passive: true });
    scrollEl.addEventListener("touchmove", onMove, { passive: false });
    scrollEl.addEventListener("touchend", onEnd);
    scrollEl.addEventListener("touchcancel", onEnd);

    return () => {
      cancelTimer();
      scrollEl.removeEventListener("touchstart", onStart);
      scrollEl.removeEventListener("touchmove", onMove);
      scrollEl.removeEventListener("touchend", onEnd);
      scrollEl.removeEventListener("touchcancel", onEnd);
      clearPagerVisuals(scrollEl, nextSheet, prevSheet);
    };
  }, [scrollRef, nextSheetRef, prevSheetRef, canNext, canPrev]);
}
