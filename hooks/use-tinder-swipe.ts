"use client";

import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "@/lib/utils";
import { computeSwipeVelocity, shouldIgnoreSwipeStart } from "./use-swipe-drawer";

const COMMIT_PX = 8;
const DISMISS_RATIO = 0.15;
const FLICK_VELOCITY = 0.35;
const FLICK_MIN_PX = 34;
const CANCEL_VELOCITY = -0.25;
const SNAP_MS = 180;
const RELEASE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const MAX_DRAG_SHIFT_PX = 110;
const DRAG_SHIFT_FACTOR = 0.72;
const DRAG_OPACITY_DROP = 0.22;

function syncTinderStageVars(
  stage: HTMLElement,
  progress: number,
  ready: boolean,
  dragging: boolean
) {
  const progressStr = progress.toFixed(4);
  const readyStr = ready ? "true" : "false";
  const draggingStr = dragging ? "true" : "false";
  stage.style.setProperty("--tinder-p", progressStr);
  stage.dataset.tinderReady = readyStr;
  stage.dataset.tinderDragging = draggingStr;
}

function clearTinderStyles(
  stage: HTMLElement,
  content: HTMLElement | null,
  stamp: HTMLElement | null
) {
  if (content) {
    content.style.transition = "";
    content.style.transform = "";
    content.style.opacity = "";
    content.style.pointerEvents = "";
  }
  syncTinderStageVars(stage, 0, false, false);
  if (stamp) {
    stamp.style.transition = "";
    stamp.style.opacity = "0";
    stamp.style.transform = "";
  }
}

function applyTinderDrag(
  stage: HTMLElement,
  content: HTMLElement,
  stamp: HTMLElement | null,
  dragX: number,
  width: number
): boolean {
  const progress = Math.min(1, dragX / Math.max(1, width * DISMISS_RATIO));
  const ready = progress >= 1;
  const shiftPx = Math.min(MAX_DRAG_SHIFT_PX, dragX * DRAG_SHIFT_FACTOR);
  const contentOpacity = 1 - progress * DRAG_OPACITY_DROP;

  content.style.transition = "none";
  content.style.transform = `translate3d(-${shiftPx.toFixed(1)}px, 0, 0)`;
  content.style.opacity = contentOpacity.toFixed(4);
  syncTinderStageVars(stage, progress, ready, true);

  if (stamp) {
    stamp.style.transition = "none";
    stamp.style.opacity = String(Math.min(1, progress * 1.5));
  }
  return ready;
}

function springContentBack(
  stage: HTMLElement,
  content: HTMLElement,
  stamp: HTMLElement | null,
  onSettled: () => void
): number {
  const reduced = prefersReducedMotion();
  if (!reduced) content.getBoundingClientRect();
  syncTinderStageVars(stage, 0, false, false);
  content.style.transition = reduced
    ? "none"
    : `transform ${SNAP_MS}ms ${RELEASE_EASING}, opacity ${SNAP_MS}ms ease-out`;
  content.style.transform = "translate3d(0px, 0px, 0px)";
  content.style.opacity = "1";
  content.style.pointerEvents = "";
  if (stamp) {
    stamp.style.transition = reduced ? "none" : "opacity 140ms ease-out";
    stamp.style.opacity = "0";
  }
  return window.setTimeout(onSettled, reduced ? 0 : SNAP_MS + 32);
}

/**
 * Right-to-left horizontal swipe gesture for News reader cards: slides only the inner
 * content inside the static card frame, reveals the centered "Bỏ qua" overlay, and awaits dismiss completion.
 */
export function useTinderSwipe(
  stageRef: React.RefObject<HTMLElement | null>,
  contentRef: React.RefObject<HTMLElement | null>,
  stampRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onDismiss: () => void,
  isDismissing = false
) {
  const onDismissRef = useRef(onDismiss);
  const isDismissingRef = useRef(isDismissing);
  const committedBySwipeRef = useRef(false);
  const wasDismissingRef = useRef(isDismissing);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  });

  useEffect(() => {
    isDismissingRef.current = isDismissing;
    const stage = stageRef.current;
    if (!stage) {
      wasDismissingRef.current = isDismissing;
      return;
    }

    if (isDismissing) {
      wasDismissingRef.current = true;
      return;
    }

    if (wasDismissingRef.current && committedBySwipeRef.current) {
      committedBySwipeRef.current = false;
      clearTinderStyles(stage, contentRef.current, stampRef.current);
    }

    wasDismissingRef.current = false;
  }, [stageRef, contentRef, stampRef, isDismissing]);

  useEffect(() => {
    const stage = stageRef.current;
    const content = contentRef.current;
    if (!enabled || !stage || !content) return;

    const clear = () => {
      committedBySwipeRef.current = false;
      clearTinderStyles(stage, content, stampRef.current);
    };
    clear();

    let startX = 0;
    let startY = 0;
    let startT = 0;
    let prevSampleX = 0;
    let prevSampleT = 0;
    let currSampleX = 0;
    let currSampleT = 0;
    let dragX = 0;
    let stageWidth = 0;
    let resetTimer = 0;
    let wasThresholdReady = false;
    let mode: "idle" | "pending" | "drag" | "ignore" = "idle";

    const cancelTimer = () => {
      if (resetTimer) {
        window.clearTimeout(resetTimer);
        resetTimer = 0;
      }
    };

    const snapBack = () => {
      cancelTimer();
      resetTimer = springContentBack(stage, content, stampRef.current, () => {
        if (mode === "idle") clear();
      });
    };

    const commitDismiss = () => {
      cancelTimer();
      committedBySwipeRef.current = true;
      const reduced = prefersReducedMotion();
      // Commit the dragged position before clearing inline styles so CSS
      // `[data-dismiss-stage="dismissing"]` glides smoothly from where the finger released.
      if (!reduced) content.getBoundingClientRect();
      syncTinderStageVars(stage, 0, false, false);
      content.style.transition = "";
      content.style.transform = "";
      content.style.opacity = "";
      content.style.pointerEvents = "none";
      if (stampRef.current) {
        stampRef.current.style.transition = reduced ? "none" : "opacity 140ms ease-out";
        stampRef.current.style.opacity = "0";
      }
      onDismissRef.current();
      // Fallback cleanup only when caller never enters an async `isDismissing` state
      resetTimer = window.setTimeout(() => {
        if (mode === "idle" && !isDismissingRef.current) {
          clear();
        }
      }, 250);
    };

    const onStart = (e: TouchEvent) => {
      cancelTimer();
      if (isDismissingRef.current || committedBySwipeRef.current || e.touches.length !== 1) {
        mode = "ignore";
        return;
      }
      const t = e.touches[0];
      if (shouldIgnoreSwipeStart(e.target, stage)) {
        mode = "ignore";
        return;
      }
      startX = t.clientX;
      startY = t.clientY;
      startT = performance.now();
      prevSampleX = startX;
      prevSampleT = startT;
      currSampleX = startX;
      currSampleT = startT;
      dragX = 0;
      wasThresholdReady = false;
      stageWidth = stage.getBoundingClientRect().width || window.innerWidth || 360;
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

      const leftDx = startX - t.clientX;
      const dy = t.clientY - startY;
      if (mode === "pending") {
        if (Math.abs(leftDx) < COMMIT_PX && Math.abs(dy) < COMMIT_PX) return;
        mode = leftDx > 0 && leftDx > Math.abs(dy) * 1.1 ? "drag" : "ignore";
        if (mode === "ignore") return;
      }

      if (e.cancelable) e.preventDefault();
      dragX = Math.max(0, leftDx - COMMIT_PX);
      const ready = applyTinderDrag(stage, content, stampRef.current, dragX, stageWidth || 360);
      if (ready && !wasThresholdReady && typeof navigator !== "undefined") {
        navigator.vibrate?.(8);
      }
      wasThresholdReady = ready;
    };

    const onEnd = () => {
      if (mode !== "drag") {
        mode = "idle";
        return;
      }
      const now = performance.now();
      const velocity = computeSwipeVelocity(
        now,
        startT,
        currSampleT,
        prevSampleT,
        currSampleX,
        prevSampleX,
        -1,
        dragX
      );
      const width = stageWidth || 360;
      mode = "idle";
      if (
        velocity >= CANCEL_VELOCITY &&
        (dragX > width * DISMISS_RATIO || (velocity > FLICK_VELOCITY && dragX > FLICK_MIN_PX))
      ) {
        commitDismiss();
      } else {
        snapBack();
      }
    };

    stage.addEventListener("touchstart", onStart, { passive: true });
    stage.addEventListener("touchmove", onMove, { passive: false });
    stage.addEventListener("touchend", onEnd);
    stage.addEventListener("touchcancel", onEnd);

    return () => {
      cancelTimer();
      stage.removeEventListener("touchstart", onStart);
      stage.removeEventListener("touchmove", onMove);
      stage.removeEventListener("touchend", onEnd);
      stage.removeEventListener("touchcancel", onEnd);
      clear();
    };
  }, [stageRef, contentRef, stampRef, enabled]);
}
