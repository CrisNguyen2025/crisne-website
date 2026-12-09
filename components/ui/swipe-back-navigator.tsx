"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { NAV_BACK } from "@/lib/navigation/transition-types";

const TOUCH_VIEWPORT_QUERY = "(max-width: 1023px)";
const OS_EDGE_GUARD_PX = 28;
const LOCK_PX = 12;
const TRIGGER_PX = 52;
const CANCEL_PX = 34;
const FLICK_DISTANCE_PX = 30;
const FLICK_VELOCITY = 0.32;
const REVERSE_FLICK_VELOCITY = -0.25;
const SAMPLE_WINDOW_MS = 16;
const RECENT_SAMPLE_MAX_AGE_MS = 100;
const HORIZONTAL_RATIO = 1.5;
const CURVE_HEIGHT = 136;
const CURVE_CENTER_Y = CURVE_HEIGHT / 2;
const EDGE_Y_PADDING = 92;
const HIDE_AFTER_CANCEL_MS = 220;

interface SwipeSession {
  touchId: number;
  startX: number;
  startY: number;
  anchorY: number;
  startTime: number;
  prevSampleX: number;
  prevSampleT: number;
  currSampleX: number;
  currSampleT: number;
  lastX: number;
  axis: "pending" | "horizontal" | "vertical";
  ready: boolean;
  cleanupTarget: (() => void) | null;
}

interface IndicatorRefs {
  layer: HTMLDivElement;
  anchor: HTMLDivElement | null;
  svg: SVGSVGElement | null;
  path: SVGPathElement | null;
  content: HTMLDivElement | null;
}

interface SwipeBackNavigatorProps {
  href: string;
  enabled?: boolean;
  label?: string;
}

function computeInstantVelocity(session: SwipeSession, releaseX: number, now: number): number {
  if (now - session.currSampleT > RECENT_SAMPLE_MAX_AGE_MS) return 0;
  const dx = releaseX - session.startX;
  const totalDt = Math.max(1, now - session.startTime);
  const sampleDt = session.currSampleT - session.prevSampleT;
  const instantaneous =
    sampleDt > 0 ? (session.currSampleX - session.prevSampleX) / sampleDt : 0;
  if (instantaneous < REVERSE_FLICK_VELOCITY) return instantaneous;
  return Math.max(instantaneous, dx / totalDt);
}

function computeShouldNavigate(
  eventType: string,
  session: SwipeSession,
  dx: number,
  releaseX: number,
  now: number,
  isHidden: boolean
): boolean {
  if (isHidden) return false;
  if (eventType === "touchcancel") {
    return session.ready && dx >= CANCEL_PX;
  }
  if (eventType !== "touchend") return false;
  if (session.ready || dx >= TRIGGER_PX) return true;

  const velocity = computeInstantVelocity(session, releaseX, now);
  return dx >= FLICK_DISTANCE_PX && velocity >= FLICK_VELOCITY;
}

function resolveSwipeAxis(
  dx: number,
  dy: number
): "pending" | "horizontal" | "vertical" {
  if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return "pending";
  return dx > 0 && dx > Math.abs(dy) * HORIZONTAL_RATIO
    ? "horizontal"
    : "vertical";
}

function findTouchById(list: TouchList, id: number): Touch | null {
  for (let i = 0; i < list.length; i += 1) {
    const touch = list.item(i);
    if (touch && touch.identifier === id) return touch;
  }
  return null;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function hasHorizontalScrollAncestor(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  let current: HTMLElement | null =
    target instanceof HTMLElement ? target : target.parentElement;
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current);
    const scrollableX =
      (style.overflowX === "auto" || style.overflowX === "scroll") &&
      current.scrollWidth > current.clientWidth + 2;
    if (scrollableX) return true;
    current = current.parentElement;
  }
  return false;
}

const BLOCKED_OVERLAY_SELECTOR =
  '[aria-modal="true"], [role="dialog"], [data-swipe-drawer], [data-abot-overlay-root], [data-abot-modal-root]';
const ACTIVE_BUBBLE_SELECTOR =
  '[data-floating-bubble][data-active="true"], [data-floating-bubble][data-dragging="true"]';
const BUBBLE_HIT_SLOP_PX = 14;

function isPointInsideFloatingBubble(clientX: number, clientY: number): boolean {
  const bubbles = document.querySelectorAll<HTMLElement>("[data-floating-bubble]");
  for (const bubble of bubbles) {
    const rect = bubble.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (
      clientX >= rect.left - BUBBLE_HIT_SLOP_PX &&
      clientX <= rect.right + BUBBLE_HIT_SLOP_PX &&
      clientY >= rect.top - BUBBLE_HIT_SLOP_PX &&
      clientY <= rect.bottom + BUBBLE_HIT_SLOP_PX
    ) {
      return true;
    }
  }
  return false;
}

function isBlockedStartTarget(
  target: EventTarget | null,
  clientX: number,
  clientY: number
): boolean {
  if (isEditableElement(target)) return true;
  if (
    target instanceof Element &&
    target.closest(`${BLOCKED_OVERLAY_SELECTOR}, [data-floating-bubble], [data-swipe-card="true"]`)
  ) {
    return true;
  }
  if (document.querySelector(BLOCKED_OVERLAY_SELECTOR)) return true;
  if (document.querySelector(ACTIVE_BUBBLE_SELECTOR)) return true;
  if (isPointInsideFloatingBubble(clientX, clientY)) return true;
  if (window.getSelection()?.toString()) return true;
  return hasHorizontalScrollAncestor(target);
}

function clampAnchorY(clientY: number): number {
  const height = window.innerHeight || 640;
  return Math.max(EDGE_Y_PADDING, Math.min(height - EDGE_Y_PADDING, clientY));
}

function buildLiquidPath(bulgeWidth: number): string {
  const c1 = 36;
  const c2 = CURVE_HEIGHT - c1;
  return `M 0 0 C 0 ${c1}, ${bulgeWidth} ${CURVE_CENTER_Y - 22}, ${bulgeWidth} ${CURVE_CENTER_Y} C ${bulgeWidth} ${CURVE_CENTER_Y + 22}, 0 ${c2}, 0 ${CURVE_HEIGHT} Z`;
}

function updateIndicatorFrame(
  refs: IndicatorRefs,
  anchorY: number,
  dx: number,
  ready: boolean
) {
  const progress = Math.max(0, Math.min(1, (dx - LOCK_PX) / (TRIGGER_PX - LOCK_PX)));
  const overPull = Math.max(0, dx - TRIGGER_PX);
  const bulgeWidth = Math.min(42, progress * 36 + overPull * 0.14);

  refs.layer.style.transition = "none";
  refs.layer.style.visibility = "visible";
  // Keep pre-ready pull subtly muted so vivid full opacity always signals an armed release
  refs.layer.style.opacity = ready
    ? "1"
    : String(Math.min(0.55, 0.12 + progress * 0.43));
  refs.layer.dataset.ready = ready ? "true" : "false";

  if (refs.anchor) {
    refs.anchor.style.top = `${anchorY}px`;
  }
  if (refs.svg) {
    refs.svg.style.transition = "none";
    refs.svg.style.transform = "scaleX(1)";
  }
  if (refs.path) {
    refs.path.setAttribute("d", buildLiquidPath(bulgeWidth));
  }
  if (refs.content) {
    const iconCenterX = bulgeWidth * 0.44;
    const contentX = iconCenterX - 12;
    refs.content.style.transition = "none";
    refs.content.style.transform = `translate3d(${contentX}px, -50%, 0)`;
  }
}

function resetIndicator(
  refs: IndicatorRefs,
  immediate: boolean,
  hideTimerRef: React.RefObject<number | null>
) {
  if (hideTimerRef.current !== null) {
    window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = null;
  }

  if (immediate) {
    // Hide immediately before Link triggers ViewTransition or during teardown
    // so the liquid curve is never frozen into the snapshot or left stuck on screen.
    refs.layer.style.transition = "none";
    refs.layer.style.opacity = "0";
    refs.layer.style.visibility = "hidden";
    refs.layer.dataset.ready = "false";
    if (refs.svg) {
      refs.svg.style.transition = "none";
      refs.svg.style.transform = "scaleX(0)";
    }
    if (refs.content) {
      refs.content.style.transition = "none";
      refs.content.style.transform = "translate3d(-16px, -50%, 0)";
    }
    return;
  }

  refs.layer.style.transition = "opacity 180ms ease-out";
  refs.layer.style.opacity = "0";
  refs.layer.dataset.ready = "false";

  if (refs.svg) {
    refs.svg.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
    refs.svg.style.transform = "scaleX(0)";
  }
  if (refs.content) {
    refs.content.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
    refs.content.style.transform = "translate3d(-16px, -50%, 0)";
  }

  hideTimerRef.current = window.setTimeout(() => {
    hideTimerRef.current = null;
    refs.layer.style.visibility = "hidden";
  }, HIDE_AFTER_CANCEL_MS);
}

/**
 * Mobile swipe-right gesture anywhere in the viewport body (yielding <28px left edge to OS)
 * to navigate up the hierarchy with a 60fps Liquid Edge Curve indicator.
 */
export function SwipeBackNavigator({
  href,
  enabled = true,
  label = "Quay lại",
}: SwipeBackNavigatorProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const linkRef = useRef<HTMLAnchorElement | null>(null);
  const sessionRef = useRef<SwipeSession | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const getRefs = (): IndicatorRefs | null => {
      if (!layerRef.current) return null;
      return {
        layer: layerRef.current,
        anchor: anchorRef.current,
        svg: svgRef.current,
        path: pathRef.current,
        content: contentRef.current,
      };
    };

    const cancelActiveSwipe = () => {
      const current = sessionRef.current;
      sessionRef.current = null;
      current?.cleanupTarget?.();
      const refs = getRefs();
      if (refs) resetIndicator(refs, true, hideTimerRef);
    };

    const finishSwipe = (e: TouchEvent) => {
      const session = sessionRef.current;
      if (!session) return;

      const releasedTouch = findTouchById(e.changedTouches, session.touchId);
      if (!releasedTouch && findTouchById(e.touches, session.touchId) && e.type !== "touchcancel") {
        return;
      }

      sessionRef.current = null;
      session.cleanupTarget?.();
      const refs = getRefs();
      if (session.axis !== "horizontal") {
        if (refs) resetIndicator(refs, true, hideTimerRef);
        return;
      }

      const releaseX = releasedTouch ? releasedTouch.clientX : session.lastX;
      const dx = releaseX - session.startX;
      const shouldNavigate = computeShouldNavigate(
        e.type,
        session,
        dx,
        releaseX,
        performance.now(),
        document.hidden
      );

      if (refs) resetIndicator(refs, shouldNavigate, hideTimerRef);
      if (shouldNavigate) {
        linkRef.current?.click();
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (sessionRef.current) cancelActiveSwipe();
      if (!window.matchMedia?.(TOUCH_VIEWPORT_QUERY).matches) return;
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (!touch || touch.clientX < OS_EDGE_GUARD_PX) return;
      if (isBlockedStartTarget(e.target, touch.clientX, touch.clientY)) return;

      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }

      // Attach release listeners directly on the start target too so React unmounts
      // mid-swipe never swallow touchend before it bubbles to window.
      let cleanupTarget: (() => void) | null = null;
      if (e.target instanceof EventTarget) {
        const target = e.target;
        const onTargetFinish = (ev: Event) => finishSwipe(ev as TouchEvent);
        target.addEventListener("touchend", onTargetFinish, { passive: true });
        target.addEventListener("touchcancel", onTargetFinish, { passive: true });
        cleanupTarget = () => {
          target.removeEventListener("touchend", onTargetFinish);
          target.removeEventListener("touchcancel", onTargetFinish);
        };
      }

      const now = performance.now();
      sessionRef.current = {
        touchId: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        anchorY: clampAnchorY(touch.clientY),
        startTime: now,
        prevSampleX: touch.clientX,
        prevSampleT: now,
        currSampleX: touch.clientX,
        currSampleT: now,
        lastX: touch.clientX,
        axis: "pending",
        ready: false,
        cleanupTarget,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const session = sessionRef.current;
      const refs = getRefs();
      if (!session || !refs) return;

      if (e.touches.length === 0 || document.querySelector(ACTIVE_BUBBLE_SELECTOR)) {
        cancelActiveSwipe();
        return;
      }

      const touch = findTouchById(e.touches, session.touchId);
      if (!touch) return;

      const now = performance.now();
      if (now - session.currSampleT >= SAMPLE_WINDOW_MS) {
        session.prevSampleX = session.currSampleX;
        session.prevSampleT = session.currSampleT;
        session.currSampleX = touch.clientX;
        session.currSampleT = now;
      }

      const dx = touch.clientX - session.startX;
      const dy = touch.clientY - session.startY;

      if (session.axis === "pending") {
        session.axis = resolveSwipeAxis(dx, dy);
        if (session.axis !== "horizontal") return;
      }

      if (session.axis !== "horizontal") return;
      if (e.cancelable) e.preventDefault();
      session.lastX = touch.clientX;

      if (dx <= LOCK_PX) {
        resetIndicator(refs, false, hideTimerRef);
        session.ready = false;
        return;
      }

      // Hysteresis: once ready (>= 52px), keep ready until deliberately pulled back < 34px
      const nextReady = session.ready ? dx >= CANCEL_PX : dx >= TRIGGER_PX;
      if (nextReady && !session.ready && navigator.userActivation?.hasBeenActive !== false) {
        navigator.vibrate?.(10);
      }
      session.ready = nextReady;
      updateIndicatorFrame(refs, session.anchorY, dx, nextReady);
    };

    const onVisibilityChange = () => {
      if (document.hidden) cancelActiveSwipe();
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", finishSwipe, { passive: true, capture: true });
    window.addEventListener("touchcancel", finishSwipe, { passive: true, capture: true });
    window.addEventListener("blur", cancelActiveSwipe);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelActiveSwipe();
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", finishSwipe, true);
      window.removeEventListener("touchcancel", finishSwipe, true);
      window.removeEventListener("blur", cancelActiveSwipe);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, href]);

  if (!enabled) return null;

  return (
    <>
      <Link
        ref={linkRef}
        href={href}
        prefetch={true}
        transitionTypes={NAV_BACK}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 size-px opacity-0"
      >
        {label}
      </Link>
      <div
        ref={layerRef}
        aria-hidden="true"
        data-ready="false"
        className="group pointer-events-none fixed inset-0 z-50 invisible opacity-0 lg:hidden"
      >
        <div
          ref={anchorRef}
          className="fixed left-0 top-1/2 -translate-y-1/2"
        >
          <svg
            ref={svgRef}
            width="56"
            height={CURVE_HEIGHT}
            viewBox={`0 0 56 ${CURVE_HEIGHT}`}
            className="block origin-left overflow-visible drop-shadow-sm"
          >
            <path
              ref={pathRef}
              d={buildLiquidPath(0)}
              className="fill-foreground/85 transition-colors duration-150 group-data-[ready=true]:fill-primary"
            />
          </svg>
          <div
            ref={contentRef}
            className="absolute left-0 top-1/2 flex items-center gap-3.5"
          >
            <span className="flex size-6 shrink-0 items-center justify-center text-background transition-transform duration-150 group-data-[ready=true]:-translate-x-0.5 group-data-[ready=true]:scale-105 group-data-[ready=true]:text-primary-foreground">
              <ChevronLeft className="block size-5" strokeWidth={2.5} />
            </span>
            <span className="max-w-36 -translate-x-2 scale-90 truncate rounded-full border border-border bg-card/95 px-3 py-1.5 text-xs font-semibold leading-none text-foreground opacity-0 shadow-md backdrop-blur-md transition-all duration-200 ease-out group-data-[ready=true]:translate-x-2.5 group-data-[ready=true]:scale-100 group-data-[ready=true]:opacity-100">
              {label}
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
