"use client";

import { useCallback, useRef } from "react";
import { prefersReducedMotion } from "@/lib/utils";

const AXIS_LOCK_PX = 10;
const COMMIT_DISTANCE_PX = 80;
const FLICK_MIN_DISTANCE_PX = 32;
const FLICK_VELOCITY_PX_PER_MS = 0.55;
const RUBBER_BAND_LIMIT_PX = 108;
const RUBBER_BAND_FACTOR = 0.28;
const SNAP_TRANSITION = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
const SECONDARY_CONTROL_SELECTOR =
  'button:not([data-card-primary-trigger]), a, input, label, select, textarea, [role="button"]:not([data-card-primary-trigger])';

export interface UseCardSwipeActionOptions {
  enabled: boolean;
  canSwipeRight: boolean;
  canSwipeLeft: boolean;
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
}

interface ActiveSwipeSession {
  touchId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastTime: number;
  velocityX: number;
  axis: "pending" | "x" | "y";
}

function findTouchById(touches: React.TouchList | undefined, touchId: number): React.Touch | null {
  if (!touches || touches.length === 0) return null;
  for (let i = 0; i < touches.length; i += 1) {
    const candidate = touches[i];
    if ((candidate.identifier ?? 0) === touchId) {
      return candidate;
    }
  }
  return touches[0] ?? null;
}

function resolveInitialAxis(rawDx: number, rawDy: number): "pending" | "x" | "y" {
  const absX = Math.abs(rawDx);
  const absY = Math.abs(rawDy);
  if (absX < AXIS_LOCK_PX && absY < AXIS_LOCK_PX) return "pending";
  return absY >= absX ? "y" : "x";
}

function resolveSwipeCommit(
  rawDx: number,
  vx: number,
  canSwipeRight: boolean,
  canSwipeLeft: boolean
): "right" | "left" | null {
  const commitRight =
    canSwipeRight &&
    (rawDx >= COMMIT_DISTANCE_PX ||
      (rawDx >= FLICK_MIN_DISTANCE_PX && vx >= FLICK_VELOCITY_PX_PER_MS));
  if (commitRight) return "right";

  const commitLeft =
    canSwipeLeft &&
    (rawDx <= -COMMIT_DISTANCE_PX ||
      (rawDx <= -FLICK_MIN_DISTANCE_PX && vx <= -FLICK_VELOCITY_PX_PER_MS));
  return commitLeft ? "left" : null;
}

function dampHorizontalOffset(dx: number, canRight: boolean, canLeft: boolean): number {
  if (dx > 0 && !canRight) return dx * 0.14;
  if (dx < 0 && !canLeft) return dx * 0.14;
  const abs = Math.abs(dx);
  if (abs <= RUBBER_BAND_LIMIT_PX) return dx;
  const sign = dx < 0 ? -1 : 1;
  return sign * (RUBBER_BAND_LIMIT_PX + (abs - RUBBER_BAND_LIMIT_PX) * RUBBER_BAND_FACTOR);
}

function paintSwipeRails(
  dx: number,
  leftRail: HTMLDivElement | null,
  rightRail: HTMLDivElement | null
): void {
  if (leftRail) {
    const progress = dx > 0 ? Math.min(1, dx / COMMIT_DISTANCE_PX) : 0;
    leftRail.style.opacity = progress > 0.02 ? progress.toFixed(3) : "0";
    leftRail.style.transform = `scale(${(0.88 + progress * 0.12).toFixed(3)})`;
  }
  if (rightRail) {
    const progress = dx < 0 ? Math.min(1, -dx / COMMIT_DISTANCE_PX) : 0;
    rightRail.style.opacity = progress > 0.02 ? progress.toFixed(3) : "0";
    rightRail.style.transform = `scale(${(0.88 + progress * 0.12).toFixed(3)})`;
  }
}

function resetSwipeDom(
  surface: HTMLElement | null,
  leftRail: HTMLDivElement | null,
  rightRail: HTMLDivElement | null
): void {
  if (surface) {
    surface.style.transition = prefersReducedMotion() ? "none" : SNAP_TRANSITION;
    surface.style.transform = "";
  }
  paintSwipeRails(0, leftRail, rightRail);
}

export function useCardSwipeAction({
  enabled,
  canSwipeRight,
  canSwipeLeft,
  onSwipeRight,
  onSwipeLeft,
}: UseCardSwipeActionOptions) {
  const surfaceRef = useRef<HTMLElement | null>(null);
  const leftRailRef = useRef<HTMLDivElement | null>(null);
  const rightRailRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<ActiveSwipeSession | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const consumeSuppressedClick = useCallback((): boolean => {
    if (suppressClickUntilRef.current <= 0) return false;
    const active = Date.now() <= suppressClickUntilRef.current;
    suppressClickUntilRef.current = 0;
    return active;
  }, []);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (!enabled || (!canSwipeRight && !canSwipeLeft)) return;
      if (e.touches.length !== 1) {
        sessionRef.current = null;
        return;
      }
      const target = e.target as Element | null;
      if (target?.closest?.(SECONDARY_CONTROL_SELECTOR)) return;

      const touch = e.touches[0];
      const now = Date.now();
      sessionRef.current = {
        touchId: touch.identifier ?? 0,
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        lastTime: now,
        velocityX: 0,
        axis: "pending",
      };
    },
    [canSwipeLeft, canSwipeRight, enabled]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const session = sessionRef.current;
      if (!session) return;
      if (e.touches.length !== 1) {
        sessionRef.current = null;
        resetSwipeDom(surfaceRef.current, leftRailRef.current, rightRailRef.current);
        return;
      }

      const touch = findTouchById(e.touches, session.touchId);
      if (!touch) return;

      const rawDx = touch.clientX - session.startX;
      const rawDy = touch.clientY - session.startY;

      if (session.axis === "pending") {
        const nextAxis = resolveInitialAxis(rawDx, rawDy);
        if (nextAxis === "pending") return;
        if (nextAxis === "y") {
          sessionRef.current = null;
          return;
        }
        session.axis = "x";
        suppressClickUntilRef.current = Date.now() + 600;
        if (surfaceRef.current) {
          surfaceRef.current.style.transition = "none";
        }
      }

      const now = Date.now();
      const dt = Math.max(1, now - session.lastTime);
      session.velocityX = (touch.clientX - session.lastX) / dt;
      session.lastX = touch.clientX;
      session.lastTime = now;

      const damped = dampHorizontalOffset(rawDx, canSwipeRight, canSwipeLeft);
      if (surfaceRef.current) {
        surfaceRef.current.style.transform = `translate3d(${damped.toFixed(1)}px, 0, 0)`;
      }
      paintSwipeRails(damped, leftRailRef.current, rightRailRef.current);
    },
    [canSwipeLeft, canSwipeRight]
  );

  const finishSwipe = useCallback(
    (e: React.TouchEvent<HTMLElement>, cancelled: boolean) => {
      const session = sessionRef.current;
      if (!session) return;
      sessionRef.current = null;

      if (session.axis !== "x") return;

      const touch = findTouchById(e.changedTouches, session.touchId);
      const endX = touch ? touch.clientX : session.lastX;
      const rawDx = endX - session.startX;
      const vx = session.velocityX;
      resetSwipeDom(surfaceRef.current, leftRailRef.current, rightRailRef.current);
      suppressClickUntilRef.current = Date.now() + 400;

      if (cancelled) return;

      const direction = resolveSwipeCommit(rawDx, vx, canSwipeRight, canSwipeLeft);
      if (direction === "right" && onSwipeRight) {
        navigator.vibrate?.(10);
        onSwipeRight();
        return;
      }
      if (direction === "left" && onSwipeLeft) {
        navigator.vibrate?.(10);
        onSwipeLeft();
      }
    },
    [canSwipeLeft, canSwipeRight, onSwipeLeft, onSwipeRight]
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLElement>) => finishSwipe(e, false),
    [finishSwipe]
  );

  const onTouchCancel = useCallback(
    (e: React.TouchEvent<HTMLElement>) => finishSwipe(e, true),
    [finishSwipe]
  );

  return {
    surfaceRef,
    leftRailRef,
    rightRailRef,
    consumeSuppressedClick,
    swipeHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
  };
}
