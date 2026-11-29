"use client";

import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "@/lib/utils";
import { computeSwipeVelocity, shouldIgnoreSwipeStart } from "./use-swipe-drawer";

const COMMIT_PX = 8;
const DISMISS_RATIO = 0.25;
const FLICK_VELOCITY = 0.35;
const FLICK_MIN_PX = 42;
const CANCEL_VELOCITY = -0.25;
const EXIT_MS = 160;
const SNAP_MS = 180;
const RELEASE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

function syncTinderStageVars(
  card: HTMLElement,
  progress: number,
  ready: boolean,
  dragging: boolean
) {
  const progressStr = progress.toFixed(4);
  const readyStr = ready ? "true" : "false";
  const draggingStr = dragging ? "true" : "false";
  card.style.setProperty("--tinder-p", progressStr);
  card.dataset.tinderReady = readyStr;
  card.dataset.tinderDragging = draggingStr;
  const stage = card.closest<HTMLElement>("[data-tinder-stage]");
  if (stage) {
    stage.style.setProperty("--tinder-p", progressStr);
    stage.dataset.tinderReady = readyStr;
    stage.dataset.tinderDragging = draggingStr;
  }
}

function clearTinderStyles(card: HTMLElement, stamp: HTMLElement | null) {
  card.style.transition = "";
  card.style.transform = "";
  card.style.opacity = "";
  card.style.pointerEvents = "";
  syncTinderStageVars(card, 0, false, false);
  if (stamp) {
    stamp.style.transition = "";
    stamp.style.opacity = "0";
    stamp.style.transform = "";
  }
}

function applyTinderDrag(
  card: HTMLElement,
  stamp: HTMLElement | null,
  dragX: number,
  dragY: number,
  width: number
): boolean {
  const rotateDeg = Math.min(9, (dragX / Math.max(240, width)) * 12);
  const progress = Math.min(1, dragX / Math.max(1, width * DISMISS_RATIO));
  const ready = progress >= 1;
  card.style.transition = "none";
  card.style.transform = `translate3d(-${dragX}px, ${dragY}px, 0) rotate(-${rotateDeg}deg)`;
  syncTinderStageVars(card, progress, ready, true);
  if (stamp) {
    stamp.style.transition = "none";
    stamp.style.opacity = String(Math.min(1, progress * 1.15));
  }
  return ready;
}

function springCardBack(
  card: HTMLElement,
  stamp: HTMLElement | null,
  onSettled: () => void
): number {
  const reduced = prefersReducedMotion();
  if (!reduced) card.getBoundingClientRect();
  syncTinderStageVars(card, 0, false, false);
  card.style.transition = reduced
    ? "none"
    : `transform ${SNAP_MS}ms ${RELEASE_EASING}, opacity ${SNAP_MS}ms ease-out`;
  card.style.transform = "translate3d(0px, 0px, 0px) rotate(0deg)";
  card.style.opacity = "1";
  card.style.pointerEvents = "";
  if (stamp) {
    stamp.style.transition = reduced ? "none" : "opacity 140ms ease-out";
    stamp.style.opacity = "0";
  }
  return window.setTimeout(onSettled, reduced ? 0 : SNAP_MS + 32);
}

/**
 * Right-to-left Tinder swipe gesture for News reader cards: tilts and stamps "Bỏ qua" while
 * dragging left, reveals the deck underlay, and awaits dismiss completion before advancing.
 */
export function useTinderSwipe(
  cardRef: React.RefObject<HTMLElement | null>,
  stampRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onDismiss: () => void,
  isDismissing = false
) {
  const onDismissRef = useRef(onDismiss);
  const isDismissingRef = useRef(isDismissing);
  const exitedBySwipeRef = useRef(false);
  const wasDismissingRef = useRef(isDismissing);
  const recoveryTimerRef = useRef(0);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  });

  useEffect(() => {
    isDismissingRef.current = isDismissing;
    const card = cardRef.current;
    if (!card) {
      wasDismissingRef.current = isDismissing;
      return;
    }

    if (isDismissing) {
      if (recoveryTimerRef.current) {
        window.clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = 0;
      }
      wasDismissingRef.current = true;
      return;
    }

    if (wasDismissingRef.current && exitedBySwipeRef.current) {
      exitedBySwipeRef.current = false;
      recoveryTimerRef.current = springCardBack(card, stampRef.current, () => {
        recoveryTimerRef.current = 0;
        clearTinderStyles(card, stampRef.current);
      });
    }

    wasDismissingRef.current = false;
  }, [cardRef, stampRef, isDismissing]);

  useEffect(() => {
    const card = cardRef.current;
    if (!enabled || !card) return;

    const clear = () => {
      exitedBySwipeRef.current = false;
      clearTinderStyles(card, stampRef.current);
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
    let dragY = 0;
    let cardWidth = 0;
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
      resetTimer = springCardBack(card, stampRef.current, () => {
        if (mode === "idle") clear();
      });
    };

    const animateDismiss = () => {
      cancelTimer();
      exitedBySwipeRef.current = true;
      const reduced = prefersReducedMotion();
      const width = cardWidth || window.innerWidth || 360;
      if (!reduced) card.getBoundingClientRect();
      syncTinderStageVars(card, 1, true, false);
      card.style.pointerEvents = "none";
      card.style.transition = reduced
        ? "none"
        : `transform ${EXIT_MS}ms ${RELEASE_EASING}, opacity ${EXIT_MS}ms ease-out`;
      card.style.transform = `translate3d(-${width + 80}px, ${dragY + 24}px, 0) rotate(-14deg)`;
      card.style.opacity = "0";
      onDismissRef.current();
      // Fallback cleanup only when caller never enters an async `isDismissing` state
      resetTimer = window.setTimeout(() => {
        if (mode === "idle" && !isDismissingRef.current && !exitedBySwipeRef.current) {
          clear();
        }
      }, 650);
    };

    const onStart = (e: TouchEvent) => {
      cancelTimer();
      if (isDismissingRef.current || exitedBySwipeRef.current || e.touches.length !== 1) {
        mode = "ignore";
        return;
      }
      const t = e.touches[0];
      if (shouldIgnoreSwipeStart(e.target, card)) {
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
      dragY = 0;
      wasThresholdReady = false;
      cardWidth = card.getBoundingClientRect().width || window.innerWidth || 360;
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
      dragY = dy * 0.14;
      const ready = applyTinderDrag(card, stampRef.current, dragX, dragY, cardWidth || 360);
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
      const width = cardWidth || 360;
      mode = "idle";
      if (
        velocity >= CANCEL_VELOCITY &&
        (dragX > width * DISMISS_RATIO || (velocity > FLICK_VELOCITY && dragX > FLICK_MIN_PX))
      ) {
        animateDismiss();
      } else {
        snapBack();
      }
    };

    card.addEventListener("touchstart", onStart, { passive: true });
    card.addEventListener("touchmove", onMove, { passive: false });
    card.addEventListener("touchend", onEnd);
    card.addEventListener("touchcancel", onEnd);

    return () => {
      cancelTimer();
      if (recoveryTimerRef.current) {
        window.clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = 0;
      }
      card.removeEventListener("touchstart", onStart);
      card.removeEventListener("touchmove", onMove);
      card.removeEventListener("touchend", onEnd);
      card.removeEventListener("touchcancel", onEnd);
      clear();
    };
  }, [cardRef, stampRef, enabled]);
}
