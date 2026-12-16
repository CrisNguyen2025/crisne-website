"use client";

import { useEffect, useRef, type RefObject } from "react";
import {
  computeSwipeVelocity,
  shouldIgnoreSwipeStart,
} from "@/hooks/use-swipe-drawer";
import { prefersReducedMotion } from "@/lib/utils";

const AXIS_LOCK_PX = 8;
const AXIS_LOCK_RATIO = 1.5;
const COMMIT_RATIO = 0.2;
const EDGE_GUARD_PX = 24;
const MAX_SHIFT_PX = 108;
const MAX_ROTATE_DEG = 3.5;
const SHIFT_FACTOR = 0.65;
const OPACITY_DROP = 0.16;
const CLICK_SUPPRESS_MS = 400;
const COMMIT_COOLDOWN_MS = 240;
const SNAP_MS = 180;
const EXIT_MS = 160;
const FLICK_VELOCITY = 0.35;
const FLICK_MIN_PX = 36;
const FLICK_MIN_MS = 16;
const SAMPLE_INTERVAL_MS = 16;
const CANCEL_VELOCITY = -0.25;
const RELEASE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const INTERACTIVE_OR_SCROLL_SELECTOR =
  'a, button, [role="button"], [role="link"], [role="menuitem"], pre, table, code.block';

export type DigestSwipeDirection = "left" | "right";
export type DigestSwipeLockResult = "pending" | "drag" | "ignore";

export function evaluateSwipeLock(
  dx: number,
  dy: number
): DigestSwipeLockResult {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < AXIS_LOCK_PX && absY < AXIS_LOCK_PX) {
    return "pending";
  }
  if (absX >= AXIS_LOCK_PX && absX >= AXIS_LOCK_RATIO * absY) {
    return "drag";
  }
  return "ignore";
}

export function evaluateSwipeRelease(
  dx: number,
  width: number
): DigestSwipeDirection | null {
  const threshold = Math.max(1, width) * COMMIT_RATIO;
  if (dx >= threshold) return "right";
  if (dx <= -threshold) return "left";
  return null;
}

function hasActiveTextSelection(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.getSelection !== "function"
  ) {
    return false;
  }
  const selection = window.getSelection();
  return Boolean(selection && selection.toString().trim().length > 0);
}

function shouldIgnoreDigestTarget(
  target: EventTarget | null,
  stage: HTMLElement
): boolean {
  if (shouldIgnoreSwipeStart(target, stage) || hasActiveTextSelection()) {
    return true;
  }
  if (target instanceof Element) {
    const blocked = target.closest(INTERACTIVE_OR_SCROLL_SELECTOR);
    if (blocked && stage.contains(blocked)) {
      return true;
    }
  }
  return false;
}

function shouldIgnoreMouseTarget(
  target: EventTarget | null,
  stage: HTMLElement
): boolean {
  if (!(target instanceof Element)) return false;
  const blocked = target.closest("[data-no-mouse-swipe]");
  return Boolean(blocked && stage.contains(blocked));
}

function isNearEdge(clientX: number, rect: DOMRect): boolean {
  if (clientX <= rect.left + EDGE_GUARD_PX || clientX <= EDGE_GUARD_PX) {
    return true;
  }
  if (clientX >= rect.right - EDGE_GUARD_PX) {
    return true;
  }
  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 0;
  return viewportWidth > 0 && clientX >= viewportWidth - EDGE_GUARD_PX;
}

function clearSwipeStyles(stage: HTMLElement, content: HTMLElement): void {
  stage.dataset.swipeDirection = "";
  stage.dataset.swipeReady = "false";
  content.style.transition = "";
  content.style.transform = "";
  content.style.opacity = "";
}

function snapSwipeBack(stage: HTMLElement, content: HTMLElement): number {
  stage.dataset.swipeDirection = "";
  stage.dataset.swipeReady = "false";
  if (prefersReducedMotion()) {
    content.style.transition = "";
    content.style.transform = "";
    content.style.opacity = "";
    return 0;
  }
  content.style.transition = `transform ${SNAP_MS}ms ${RELEASE_EASING}, opacity ${SNAP_MS}ms ease-out`;
  content.style.transform = "translate3d(0px, 0px, 0px)";
  content.style.opacity = "1";
  return window.setTimeout(() => {
    content.style.transition = "";
    content.style.transform = "";
    content.style.opacity = "";
  }, SNAP_MS + 24);
}

function applyDragVisuals(
  stage: HTMLElement,
  content: HTMLElement,
  dx: number,
  stageWidth: number
): boolean {
  const ready = evaluateSwipeRelease(dx, stageWidth) !== null;
  stage.dataset.swipeDirection = dx >= 0 ? "right" : "left";
  stage.dataset.swipeReady = ready ? "true" : "false";
  if (!prefersReducedMotion()) {
    const progress = Math.min(
      1,
      Math.abs(dx) / Math.max(1, stageWidth * COMMIT_RATIO)
    );
    const shift = Math.max(
      -MAX_SHIFT_PX,
      Math.min(MAX_SHIFT_PX, dx * SHIFT_FACTOR)
    );
    const rot = (shift / MAX_SHIFT_PX) * MAX_ROTATE_DEG;
    content.style.transition = "none";
    content.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0) rotate(${rot.toFixed(2)}deg)`;
    content.style.opacity = (1 - progress * OPACITY_DROP).toFixed(4);
  }
  return ready;
}

function resolveFlickDirection(
  dx: number,
  now: number,
  startT: number,
  currSampleT: number,
  prevSampleT: number,
  currSampleX: number,
  prevSampleX: number
): DigestSwipeDirection | null {
  if (
    Math.abs(dx) < FLICK_MIN_PX ||
    now - startT < FLICK_MIN_MS ||
    currSampleT <= startT
  ) {
    return null;
  }
  const sign = dx > 0 ? 1 : -1;
  const velocity = computeSwipeVelocity(
    now,
    startT,
    currSampleT,
    prevSampleT,
    currSampleX,
    prevSampleX,
    sign,
    Math.abs(dx)
  );
  if (velocity >= CANCEL_VELOCITY && velocity > FLICK_VELOCITY) {
    return sign > 0 ? "right" : "left";
  }
  return null;
}

function animateSwipeExit(
  stage: HTMLElement,
  content: HTMLElement,
  direction: DigestSwipeDirection,
  onDone: () => void
): number {
  const sign = direction === "right" ? 1 : -1;
  stage.dataset.swipeDirection = "";
  stage.dataset.swipeReady = "false";
  content.getBoundingClientRect();
  content.style.transition = `transform ${EXIT_MS}ms ${RELEASE_EASING}, opacity ${EXIT_MS}ms ease-out`;
  content.style.transform = `translate3d(${sign * 115}%, 0, 0) rotate(${sign * 4}deg)`;
  content.style.opacity = "0";
  return window.setTimeout(onDone, EXIT_MS);
}

interface UseDigestSwipeOptions {
  stageRef: RefObject<HTMLElement | null>;
  contentRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  onSwipe: (direction: DigestSwipeDirection) => void;
  onTap?: () => void;
  shouldExit?: (direction: DigestSwipeDirection) => boolean;
}

export function useDigestSwipe({
  stageRef,
  contentRef,
  enabled,
  onSwipe,
  onTap,
  shouldExit,
}: UseDigestSwipeOptions): void {
  const onSwipeRef = useRef(onSwipe);
  const onTapRef = useRef(onTap);
  const shouldExitRef = useRef(shouldExit);

  useEffect(() => {
    onSwipeRef.current = onSwipe;
    onTapRef.current = onTap;
    shouldExitRef.current = shouldExit;
  });

  useEffect(() => {
    const stage = stageRef.current;
    const content = contentRef.current;
    if (!stage || !content) return;

    clearSwipeStyles(stage, content);
    if (!enabled) return;

    const activePointers = new Set<number>();
    let mode: "idle" | "pending" | "drag" | "ignore" = "idle";
    let primaryPointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startT = 0;
    let prevSampleX = 0;
    let prevSampleT = 0;
    let currSampleX = 0;
    let currSampleT = 0;
    let stageWidth = 360;
    let resetTimer = 0;
    let exitTimer = 0;
    let isExiting = false;
    let wasThresholdReady = false;
    let suppressClickUntil = 0;
    let cooldownUntil = 0;

    const cancelResetTimer = () => {
      if (resetTimer) {
        window.clearTimeout(resetTimer);
        resetTimer = 0;
      }
    };

    const cancelExitTimer = () => {
      if (exitTimer) {
        window.clearTimeout(exitTimer);
        exitTimer = 0;
      }
      isExiting = false;
    };

    const abortDrag = (shouldSnap: boolean) => {
      const wasDragging = mode === "drag";
      mode = "ignore";
      primaryPointerId = null;
      wasThresholdReady = false;
      cancelResetTimer();
      if (shouldSnap && wasDragging) {
        resetTimer = snapSwipeBack(stage, content);
      } else {
        clearSwipeStyles(stage, content);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (isExiting) return;
      if (
        e.pointerType === "mouse" &&
        (e.button !== 0 || shouldIgnoreMouseTarget(e.target, stage))
      ) {
        return;
      }
      cancelResetTimer();
      clearSwipeStyles(stage, content);
      activePointers.add(e.pointerId);

      if (activePointers.size > 1 || e.button > 0) {
        abortDrag(true);
        return;
      }

      const rect = stage.getBoundingClientRect();
      if (
        isNearEdge(e.clientX, rect) ||
        shouldIgnoreDigestTarget(e.target, stage)
      ) {
        mode = "ignore";
        return;
      }

      primaryPointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startT = performance.now();
      prevSampleX = startX;
      prevSampleT = startT;
      currSampleX = startX;
      currSampleT = startT;
      wasThresholdReady = false;
      stageWidth = rect.width || window.innerWidth || 360;
      mode = "pending";
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isExiting || e.pointerId !== primaryPointerId) return;
      if (activePointers.size > 1 || hasActiveTextSelection()) {
        abortDrag(true);
        return;
      }
      if (mode === "idle" || mode === "ignore") return;

      const now = performance.now();
      if (now - currSampleT >= SAMPLE_INTERVAL_MS) {
        prevSampleX = currSampleX;
        prevSampleT = currSampleT;
        currSampleX = e.clientX;
        currSampleT = now;
      }

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (mode === "pending") {
        const lock = evaluateSwipeLock(dx, dy);
        if (lock === "pending") return;
        mode = lock;
        if (lock === "ignore") return;
        try {
          stage.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore environments without active pointer capture
        }
      }

      const ready = applyDragVisuals(stage, content, dx, stageWidth);
      if (ready && !wasThresholdReady && typeof navigator !== "undefined") {
        navigator.vibrate?.(8);
      }
      wasThresholdReady = ready;
    };

    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (isExiting || e.pointerId !== primaryPointerId) return;

      const wasPending = mode === "pending";
      const wasDragging = mode === "drag";
      const dx = e.clientX - startX;
      mode = "idle";
      primaryPointerId = null;
      wasThresholdReady = false;
      try {
        if (stage.hasPointerCapture?.(e.pointerId)) {
          stage.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }

      if (!wasDragging) {
        clearSwipeStyles(stage, content);
        if (wasPending && !hasActiveTextSelection()) {
          onTapRef.current?.();
        }
        return;
      }

      const now = performance.now();
      suppressClickUntil = now + CLICK_SUPPRESS_MS;
      const direction =
        evaluateSwipeRelease(dx, stageWidth) ??
        resolveFlickDirection(
          dx,
          now,
          startT,
          currSampleT,
          prevSampleT,
          currSampleX,
          prevSampleX
        );
      if (direction && now >= cooldownUntil) {
        cooldownUntil = now + COMMIT_COOLDOWN_MS;
        if (shouldExitRef.current?.(direction) && !prefersReducedMotion()) {
          cancelExitTimer();
          isExiting = true;
          exitTimer = animateSwipeExit(stage, content, direction, () => {
            isExiting = false;
            exitTimer = 0;
            clearSwipeStyles(stage, content);
            onSwipeRef.current(direction);
          });
          return;
        }
        clearSwipeStyles(stage, content);
        onSwipeRef.current(direction);
        return;
      }

      cancelResetTimer();
      resetTimer = snapSwipeBack(stage, content);
    };

    const onPointerCancel = (e: PointerEvent) => {
      // Touch starts with implicit capture on the child. Moving capture to
      // the stage bubbles a loss from that child while the drag is still live.
      if (
        e.type === "lostpointercapture" &&
        e.target !== stage &&
        mode === "drag"
      )
        return;
      activePointers.delete(e.pointerId);
      if (isExiting) return;
      abortDrag(true);
      if (activePointers.size === 0) {
        mode = "idle";
      }
    };

    const onWindowCancel = () => {
      activePointers.clear();
      cancelExitTimer();
      abortDrag(true);
      mode = "idle";
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        onWindowCancel();
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    stage.addEventListener("pointerdown", onPointerDown);
    stage.addEventListener("pointermove", onPointerMove);
    stage.addEventListener("pointerup", onPointerUp);
    stage.addEventListener("pointercancel", onPointerCancel);
    stage.addEventListener("lostpointercapture", onPointerCancel);
    stage.addEventListener("click", onClickCapture, true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("orientationchange", onWindowCancel);
    window.addEventListener("blur", onWindowCancel);

    return () => {
      cancelResetTimer();
      cancelExitTimer();
      stage.removeEventListener("pointerdown", onPointerDown);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerup", onPointerUp);
      stage.removeEventListener("pointercancel", onPointerCancel);
      stage.removeEventListener("lostpointercapture", onPointerCancel);
      stage.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("orientationchange", onWindowCancel);
      window.removeEventListener("blur", onWindowCancel);
      clearSwipeStyles(stage, content);
    };
  }, [stageRef, contentRef, enabled]);
}
