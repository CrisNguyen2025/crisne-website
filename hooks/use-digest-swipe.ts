"use client";

import { useEffect, useRef, type RefObject } from "react";
import { shouldIgnoreSwipeStart } from "@/hooks/use-swipe-drawer";
import { prefersReducedMotion } from "@/lib/utils";

const AXIS_LOCK_PX = 8;
const AXIS_LOCK_RATIO = 1.5;
const COMMIT_RATIO = 0.2;
const EDGE_GUARD_PX = 24;
const MAX_SHIFT_PX = 108;
const SHIFT_FACTOR = 0.65;
const OPACITY_DROP = 0.16;
const CLICK_SUPPRESS_MS = 400;
const COMMIT_COOLDOWN_MS = 240;
const SNAP_MS = 180;
const RELEASE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const INTERACTIVE_OR_SCROLL_SELECTOR =
  'a, button, [role="button"], [role="link"], [role="menuitem"], pre, code.block';

export type DigestSwipeDirection = "left" | "right";
export type DigestSwipeLockResult = "pending" | "drag" | "ignore";

export function evaluateSwipeLock(dx: number, dy: number): DigestSwipeLockResult {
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
  if (typeof window === "undefined" || typeof window.getSelection !== "function") {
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
): void {
  const ready = evaluateSwipeRelease(dx, stageWidth) !== null;
  stage.dataset.swipeDirection = dx >= 0 ? "right" : "left";
  stage.dataset.swipeReady = ready ? "true" : "false";
  if (prefersReducedMotion()) {
    return;
  }
  const progress = Math.min(1, Math.abs(dx) / Math.max(1, stageWidth * COMMIT_RATIO));
  const shift = Math.max(-MAX_SHIFT_PX, Math.min(MAX_SHIFT_PX, dx * SHIFT_FACTOR));
  content.style.transition = "none";
  content.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0)`;
  content.style.opacity = (1 - progress * OPACITY_DROP).toFixed(4);
}

interface UseDigestSwipeOptions {
  stageRef: RefObject<HTMLElement | null>;
  contentRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  onSwipe: (direction: DigestSwipeDirection) => void;
}

export function useDigestSwipe({
  stageRef,
  contentRef,
  enabled,
  onSwipe,
}: UseDigestSwipeOptions): void {
  const onSwipeRef = useRef(onSwipe);

  useEffect(() => {
    onSwipeRef.current = onSwipe;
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
    let stageWidth = 360;
    let resetTimer = 0;
    let suppressClickUntil = 0;
    let cooldownUntil = 0;

    const cancelResetTimer = () => {
      if (resetTimer) {
        window.clearTimeout(resetTimer);
        resetTimer = 0;
      }
    };

    const abortDrag = (shouldSnap: boolean) => {
      const wasDragging = mode === "drag";
      mode = "ignore";
      primaryPointerId = null;
      cancelResetTimer();
      if (shouldSnap && wasDragging) {
        resetTimer = snapSwipeBack(stage, content);
      } else {
        clearSwipeStyles(stage, content);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      cancelResetTimer();
      clearSwipeStyles(stage, content);
      activePointers.add(e.pointerId);

      if (activePointers.size > 1 || e.button > 0) {
        abortDrag(true);
        return;
      }

      const rect = stage.getBoundingClientRect();
      if (isNearEdge(e.clientX, rect) || shouldIgnoreDigestTarget(e.target, stage)) {
        mode = "ignore";
        return;
      }

      primaryPointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      stageWidth = rect.width || window.innerWidth || 360;
      mode = "pending";
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || e.pointerId !== primaryPointerId) return;
      if (activePointers.size > 1 || hasActiveTextSelection()) {
        abortDrag(true);
        return;
      }
      if (mode === "idle" || mode === "ignore") return;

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

      applyDragVisuals(stage, content, dx, stageWidth);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      activePointers.delete(e.pointerId);
      if (e.pointerId !== primaryPointerId) return;

      const wasDragging = mode === "drag";
      const dx = e.clientX - startX;
      mode = "idle";
      primaryPointerId = null;
      try {
        if (stage.hasPointerCapture?.(e.pointerId)) {
          stage.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }

      if (!wasDragging) {
        clearSwipeStyles(stage, content);
        return;
      }

      suppressClickUntil = performance.now() + CLICK_SUPPRESS_MS;
      const direction = evaluateSwipeRelease(dx, stageWidth);
      const now = performance.now();
      if (direction && now >= cooldownUntil) {
        cooldownUntil = now + COMMIT_COOLDOWN_MS;
        clearSwipeStyles(stage, content);
        onSwipeRef.current(direction);
        return;
      }

      cancelResetTimer();
      resetTimer = snapSwipeBack(stage, content);
    };

    const onPointerCancel = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      abortDrag(true);
      if (activePointers.size === 0) {
        mode = "idle";
      }
    };

    const onWindowCancel = () => {
      activePointers.clear();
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
