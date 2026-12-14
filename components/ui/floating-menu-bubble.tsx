"use client";

import React, { useEffect, useRef } from "react";
import { List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { prefersReducedMotion } from "@/lib/utils";

const STORAGE_KEY = "crisne:lesson-menu-bubble-pos";
const FALLBACK_WIDTH = 104;
const FALLBACK_HEIGHT = 44;
const EDGE_MARGIN_X = 12;
const MARGIN_TOP = 16;
const MARGIN_BOTTOM = 24;
const DRAG_THRESHOLD_PX = 6;
const FLING_VELOCITY_PX_MS = 0.35;
const DEFAULT_SIDE: "left" | "right" = "left";
const DEFAULT_EDGE: "top" | "bottom" = "bottom";
const DEFAULT_OFFSET_Y = 96;

interface SavedBubblePos {
  side: "left" | "right";
  edge: "top" | "bottom";
  offsetY: number;
}

interface LegacySavedBubblePos {
  side?: unknown;
  yRatio?: unknown;
  edge?: unknown;
  offsetY?: unknown;
}

interface DragState {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startLeft: number;
  startTop: number;
  currentLeft: number;
  currentTop: number;
  lastX: number;
  lastTime: number;
  velocityX: number;
  dragging: boolean;
}

interface FloatingMenuBubbleProps {
  onOpen: () => void;
  visible?: boolean;
  label?: string;
  text?: string;
  badge?: React.ReactNode;
  icon?: React.ComponentType<{
    className?: string;
    strokeWidth?: number;
    "aria-hidden"?: boolean | "true" | "false";
  }>;
  storageKey?: string;
  defaultSide?: "left" | "right";
  defaultOffsetY?: number;
  marginBottom?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getViewportBounds(el: HTMLElement | null, marginBottom = MARGIN_BOTTOM) {
  const width = window.innerWidth || 390;
  const height = window.innerHeight || 844;
  const bubbleWidth = el?.offsetWidth || FALLBACK_WIDTH;
  const bubbleHeight = el?.offsetHeight || FALLBACK_HEIGHT;
  const minX = EDGE_MARGIN_X;
  const maxX = Math.max(minX, width - bubbleWidth - EDGE_MARGIN_X);
  const minY = MARGIN_TOP;
  const maxY = Math.max(minY, height - bubbleHeight - marginBottom);
  return { width, height, bubbleWidth, bubbleHeight, minX, maxX, minY, maxY };
}

function readSavedPos(
  el: HTMLElement | null,
  storageKey: string,
  defaultSide: "left" | "right",
  defaultOffsetY: number,
  marginBottom: number
): SavedBubblePos {
  const fallback: SavedBubblePos = {
    side: defaultSide,
    edge: DEFAULT_EDGE,
    offsetY: defaultOffsetY,
  };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as LegacySavedBubblePos;
    const side = parsed.side === "right" ? "right" : "left";

    if (
      (parsed.edge === "top" || parsed.edge === "bottom") &&
      typeof parsed.offsetY === "number" &&
      Number.isFinite(parsed.offsetY)
    ) {
      return { side, edge: parsed.edge, offsetY: Math.max(0, parsed.offsetY) };
    }

    // Migrate legacy viewport-ratio coordinates once to fixed pixel offset so subsequent
    // mobile address-bar resizes never pull the docked bubble up and down.
    if (
      typeof parsed.yRatio === "number" &&
      Number.isFinite(parsed.yRatio) &&
      parsed.yRatio >= 0 &&
      parsed.yRatio <= 1
    ) {
      const { height, bubbleHeight, minY, maxY } = getViewportBounds(el, marginBottom);
      const legacyY = clamp(minY + parsed.yRatio * (maxY - minY), minY, maxY);
      const edge: "top" | "bottom" = parsed.yRatio >= 0.5 ? "bottom" : "top";
      const offsetY = Math.round(
        edge === "bottom" ? Math.max(marginBottom, height - (legacyY + bubbleHeight)) : legacyY
      );
      const migrated: SavedBubblePos = { side, edge, offsetY };
      writeSavedPos(storageKey, migrated);
      return migrated;
    }

    return fallback;
  } catch {
    return fallback;
  }
}

function writeSavedPos(storageKey: string, pos: SavedBubblePos) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(pos));
  } catch {
    // Ignore storage errors in private browsing
  }
}

function resolveClampedOffsetY(
  pos: SavedBubblePos,
  el: HTMLElement | null,
  marginBottom: number
): number {
  const { height, bubbleHeight } = getViewportBounds(el, marginBottom);
  const minOffset = pos.edge === "bottom" ? marginBottom : MARGIN_TOP;
  const oppositeMargin = pos.edge === "bottom" ? MARGIN_TOP : marginBottom;
  const maxOffset = Math.max(minOffset, height - bubbleHeight - oppositeMargin);
  return clamp(pos.offsetY, minOffset, maxOffset);
}

function applyDockedPosition(el: HTMLElement, pos: SavedBubblePos, marginBottom: number) {
  const offsetY = resolveClampedOffsetY(pos, el, marginBottom);
  el.style.left = pos.side === "left" ? `${EDGE_MARGIN_X}px` : "auto";
  el.style.right = pos.side === "right" ? `${EDGE_MARGIN_X}px` : "auto";
  if (pos.edge === "bottom") {
    el.style.top = "auto";
    el.style.bottom = `calc(${offsetY}px + env(safe-area-inset-bottom, 0px))`;
  } else {
    el.style.bottom = "auto";
    el.style.top = `calc(${offsetY}px + env(safe-area-inset-top, 0px))`;
  }
  el.style.transition = "none";
  el.style.transform = "translate3d(0, 0, 0)";
  el.style.opacity = "1";
}

/**
 * Draggable mobile floating menu mini-pill (Zalo / Messenger style) that docks in fixed
 * CSS edge offsets (`left`/`right` + `top`/`bottom`) so dynamic mobile address-bar resizes
 * during content scrolling never shift the bubble up or down.
 */
export function FloatingMenuBubble({
  onOpen,
  visible = true,
  label = "Mở mục lục bài học",
  text = "Mục lục",
  badge,
  icon: Icon = List,
  storageKey = STORAGE_KEY,
  defaultSide = DEFAULT_SIDE,
  defaultOffsetY = DEFAULT_OFFSET_Y,
  marginBottom = MARGIN_BOTTOM,
}: FloatingMenuBubbleProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<SavedBubblePos>({
    side: defaultSide,
    edge: DEFAULT_EDGE,
    offsetY: defaultOffsetY,
  });
  const appliedOffsetRef = useRef<number | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const lastDragEndRef = useRef(0);

  useEffect(() => {
    if (!visible) return;
    const el = wrapRef.current;
    if (!el) return;

    const initial = readSavedPos(el, storageKey, defaultSide, defaultOffsetY, marginBottom);
    posRef.current = initial;
    applyDockedPosition(el, initial, marginBottom);
    appliedOffsetRef.current = resolveClampedOffsetY(initial, el, marginBottom);

    // Only adjust if the viewport shrinks too small for the stored offset; ignore typical
    // mobile URL-bar height collapses/expansions during vertical scrolling.
    const handleViewportResize = () => {
      if (dragRef.current) return;
      const node = wrapRef.current;
      if (!node) return;
      const clampedOffset = resolveClampedOffsetY(posRef.current, node, marginBottom);
      if (clampedOffset !== appliedOffsetRef.current) {
        applyDockedPosition(node, posRef.current, marginBottom);
        appliedOffsetRef.current = clampedOffset;
      }
    };

    window.addEventListener("resize", handleViewportResize, { passive: true });
    return () => window.removeEventListener("resize", handleViewportResize);
  }, [visible, storageKey, defaultSide, defaultOffsetY, marginBottom]);

  if (!visible) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const el = wrapRef.current;
    if (!el) return;

    e.stopPropagation();
    el.dataset.active = "true";
    el.setPointerCapture?.(e.pointerId);

    const rect = el.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft: rect.left,
      startTop: rect.top,
      currentLeft: rect.left,
      currentTop: rect.top,
      lastX: e.clientX,
      lastTime: performance.now(),
      velocityX: 0,
      dragging: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = wrapRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !el) return;

    const rawDx = e.clientX - drag.startClientX;
    const rawDy = e.clientY - drag.startClientY;

    if (!drag.dragging) {
      if (Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) return;
      drag.dragging = true;
      el.dataset.dragging = "true";
    }

    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    drag.velocityX = (e.clientX - drag.lastX) / dt;
    drag.lastX = e.clientX;
    drag.lastTime = now;

    const { minX, maxX, minY, maxY } = getViewportBounds(el, marginBottom);
    const nextLeft = clamp(drag.startLeft + rawDx, minX, maxX);
    const nextTop = clamp(drag.startTop + rawDy, minY, maxY);
    drag.currentLeft = nextLeft;
    drag.currentTop = nextTop;

    el.style.transition = "none";
    el.style.transform = `translate3d(${nextLeft - drag.startLeft}px, ${nextTop - drag.startTop}px, 0)`;
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = wrapRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (el) {
      el.dataset.active = "false";
      el.dataset.dragging = "false";
      if (el.hasPointerCapture?.(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    }

    if (!drag.dragging || !el) return;
    lastDragEndRef.current = performance.now();

    const { width, height, bubbleWidth, bubbleHeight, minY, maxY } = getViewportBounds(
      el,
      marginBottom
    );
    const centerX = drag.currentLeft + bubbleWidth / 2;
    let side: "left" | "right" = centerX >= width / 2 ? "right" : "left";
    if (drag.velocityX >= FLING_VELOCITY_PX_MS) side = "right";
    if (drag.velocityX <= -FLING_VELOCITY_PX_MS) side = "left";

    const clampedTop = clamp(drag.currentTop, minY, maxY);
    const edge: "top" | "bottom" = clampedTop + bubbleHeight / 2 >= height / 2 ? "bottom" : "top";
    const offsetY = Math.round(
      edge === "bottom" ? Math.max(marginBottom, height - (clampedTop + bubbleHeight)) : clampedTop
    );

    const nextPos: SavedBubblePos = { side, edge, offsetY };
    posRef.current = nextPos;
    writeSavedPos(storageKey, nextPos);
    appliedOffsetRef.current = resolveClampedOffsetY(nextPos, el, marginBottom);

    // Dock at target CSS edge, measure settled rect (including env safe-area insets),
    // then FLIP-animate smoothly from the drag release point to translate3d(0, 0, 0).
    applyDockedPosition(el, nextPos, marginBottom);
    if (prefersReducedMotion()) return;
    const settled = el.getBoundingClientRect();
    const flipX = drag.currentLeft - settled.left;
    const flipY = drag.currentTop - settled.top;
    el.style.transform = `translate3d(${flipX}px, ${flipY}px, 0)`;
    el.getBoundingClientRect();
    el.style.transition =
      "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease";
    el.style.transform = "translate3d(0, 0, 0)";
  };

  return (
    <div
      ref={wrapRef}
      data-floating-bubble="true"
      data-active="false"
      data-dragging="false"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      className="group fixed z-40 touch-none select-none opacity-0 lg:hidden"
    >
      <Button
        type="button"
        variant="outline"
        aria-label={label}
        onClick={() => {
          if (performance.now() - lastDragEndRef.current < 150) return;
          onOpen();
        }}
        className="h-11 cursor-grab gap-2 rounded-full border-border bg-card/95 pl-2 pr-3.5 text-foreground shadow-lg backdrop-blur-md transition-[transform,box-shadow,background-color] duration-150 hover:bg-card active:scale-95 group-data-[dragging=true]:scale-105 group-data-[dragging=true]:cursor-grabbing group-data-[dragging=true]:border-primary/40 group-data-[dragging=true]:shadow-xl"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
          <Icon className="size-4" strokeWidth={2.25} aria-hidden="true" />
        </span>
        <span className="whitespace-nowrap text-xs font-semibold tracking-tight">
          {text}
        </span>
        {badge}
      </Button>
    </div>
  );
}
