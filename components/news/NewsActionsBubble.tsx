"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Rss, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "crisne:news-actions-bubble-pos";
const FALLBACK_WIDTH = 108;
const FALLBACK_HEIGHT = 44;
const EDGE_MARGIN_X = 12;
const MARGIN_TOP = 64;
const MARGIN_BOTTOM = 76;
const DRAG_THRESHOLD_PX = 6;
const FLING_VELOCITY_PX_MS = 0.35;
const HOLD_OPEN_MS = 180;
const TOP_STACK_FLIP_PX = 196;
const DEFAULT_SIDE: "left" | "right" = "right";
const DEFAULT_EDGE: "top" | "bottom" = "bottom";
const DEFAULT_OFFSET_Y = 84;

type ActionId = "filter" | "sources";

interface SavedBubblePos {
  side: "left" | "right";
  edge: "top" | "bottom";
  offsetY: number;
}

interface RawSavedBubblePos {
  side?: unknown;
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
  openedByHold: boolean;
}

interface NewsActionsBubbleProps {
  visible?: boolean;
  sourcesCount: number;
  activeFilterCount: number;
  isFilterOpen: boolean;
  isSourcesOpen: boolean;
  onToggleFilterOpen: () => void;
  onOpenSources: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getViewportBounds(el: HTMLElement | null) {
  const width = window.innerWidth || 390;
  const height = window.innerHeight || 844;
  const bubbleWidth = el?.offsetWidth || FALLBACK_WIDTH;
  const bubbleHeight = el?.offsetHeight || FALLBACK_HEIGHT;
  const minX = EDGE_MARGIN_X;
  const maxX = Math.max(minX, width - bubbleWidth - EDGE_MARGIN_X);
  const minY = MARGIN_TOP;
  const maxY = Math.max(minY, height - bubbleHeight - MARGIN_BOTTOM);
  return { width, height, bubbleWidth, bubbleHeight, minX, maxX, minY, maxY };
}

function readSavedPos(): SavedBubblePos {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw)
      return {
        side: DEFAULT_SIDE,
        edge: DEFAULT_EDGE,
        offsetY: DEFAULT_OFFSET_Y,
      };
    const parsed = JSON.parse(raw) as RawSavedBubblePos;
    const side = parsed.side === "left" ? "left" : "right";
    if (
      (parsed.edge === "top" || parsed.edge === "bottom") &&
      typeof parsed.offsetY === "number" &&
      Number.isFinite(parsed.offsetY)
    ) {
      return { side, edge: parsed.edge, offsetY: Math.max(0, parsed.offsetY) };
    }
    return {
      side: DEFAULT_SIDE,
      edge: DEFAULT_EDGE,
      offsetY: DEFAULT_OFFSET_Y,
    };
  } catch {
    return {
      side: DEFAULT_SIDE,
      edge: DEFAULT_EDGE,
      offsetY: DEFAULT_OFFSET_Y,
    };
  }
}

function writeSavedPos(pos: SavedBubblePos) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage errors in private browsing
  }
}

function resolveClampedOffsetY(
  pos: SavedBubblePos,
  el: HTMLElement | null
): number {
  const { height, bubbleHeight } = getViewportBounds(el);
  const minOffset = pos.edge === "bottom" ? MARGIN_BOTTOM : MARGIN_TOP;
  const oppositeMargin = pos.edge === "bottom" ? MARGIN_TOP : MARGIN_BOTTOM;
  const maxOffset = Math.max(minOffset, height - bubbleHeight - oppositeMargin);
  return clamp(pos.offsetY, minOffset, maxOffset);
}

function applyDockedPosition(el: HTMLElement, pos: SavedBubblePos) {
  const offsetY = resolveClampedOffsetY(pos, el);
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

function isActionId(value: string | undefined): value is ActionId {
  return value === "filter" || value === "sources";
}

function resolveActionAtPoint(
  menuEl: HTMLElement | null,
  clientX: number,
  clientY: number
): ActionId | null {
  if (typeof document.elementFromPoint === "function") {
    const hit = document.elementFromPoint(clientX, clientY);
    const btn = hit?.closest<HTMLElement>("[data-bubble-action]");
    const id = btn?.dataset.bubbleAction;
    if (isActionId(id)) return id;
  }
  if (!menuEl) return null;
  const buttons = menuEl.querySelectorAll<HTMLElement>("[data-bubble-action]");
  for (const btn of buttons) {
    const rect = btn.getBoundingClientRect();
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    ) {
      const id = btn.dataset.bubbleAction;
      if (isActionId(id)) return id;
    }
  }
  return null;
}

function releaseBubblePointer(
  el: HTMLElement | null,
  pointerId: number,
  keepActive: boolean
) {
  if (!el) return;
  el.dataset.active = keepActive ? "true" : "false";
  el.dataset.dragging = "false";
  if (el.hasPointerCapture?.(pointerId)) {
    el.releasePointerCapture(pointerId);
  }
}

function computeSettledPos(el: HTMLElement, drag: DragState): SavedBubblePos {
  const { width, height, bubbleWidth, bubbleHeight, minY, maxY } =
    getViewportBounds(el);
  const centerX = drag.currentLeft + bubbleWidth / 2;
  let nextSide: "left" | "right" = centerX >= width / 2 ? "right" : "left";
  if (drag.velocityX >= FLING_VELOCITY_PX_MS) nextSide = "right";
  if (drag.velocityX <= -FLING_VELOCITY_PX_MS) nextSide = "left";

  const clampedTop = clamp(drag.currentTop, minY, maxY);
  const edge: "top" | "bottom" =
    clampedTop + bubbleHeight / 2 >= height / 2 ? "bottom" : "top";
  const offsetY = Math.round(
    edge === "bottom"
      ? Math.max(MARGIN_BOTTOM, height - (clampedTop + bubbleHeight))
      : clampedTop
  );
  return { side: nextSide, edge, offsetY };
}

function animateSettledDock(
  el: HTMLElement,
  drag: DragState,
  nextPos: SavedBubblePos
) {
  applyDockedPosition(el, nextPos);
  const settled = el.getBoundingClientRect();
  const flipX = drag.currentLeft - settled.left;
  const flipY = drag.currentTop - settled.top;
  el.style.transform = `translate3d(${flipX}px, ${flipY}px, 0)`;
  el.getBoundingClientRect();
  el.style.transition =
    "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease";
  el.style.transform = "translate3d(0, 0, 0)";
}

function BubbleQuickMenu({
  menuRef,
  side,
  stackDirection,
  hoveredAction,
  activeFilterCount,
  isFilterOpen,
  isSourcesOpen,
  sourcesCount,
  onExecute,
}: {
  menuRef: React.RefObject<HTMLDivElement | null>;
  side: "left" | "right";
  stackDirection: "up" | "down";
  hoveredAction: ActionId | null;
  activeFilterCount: number;
  isFilterOpen: boolean;
  isSourcesOpen: boolean;
  sourcesCount: number;
  onExecute: (actionId: ActionId) => void;
}) {
  return (
    <div
      ref={menuRef}
      data-bubble-menu="true"
      role="menu"
      aria-label="Tác vụ nhanh News"
      className={cn(
        "absolute flex gap-2",
        side === "right" ? "right-0 items-end" : "left-0 items-start",
        stackDirection === "up"
          ? "bottom-full mb-2.5 flex-col-reverse"
          : "top-full mt-2.5 flex-col"
      )}
    >
      <Button
        type="button"
        variant="outline"
        role="menuitem"
        data-bubble-action="filter"
        onClick={() => onExecute("filter")}
        className={cn(
          "h-10 gap-2 rounded-full border-border bg-card/95 px-3.5 text-xs font-medium text-foreground shadow-lg backdrop-blur-md transition-[transform,background-color,color] duration-150 ease-out motion-reduce:transition-none cursor-pointer",
          (isFilterOpen || activeFilterCount > 0) &&
            "border-[var(--editorial-accent)]/40 text-[var(--editorial-accent)]",
          hoveredAction === "filter" &&
            "scale-105 border-primary bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground"
        )}
      >
        <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />
        <span>Bộ lọc</span>
        {activeFilterCount > 0 && (
          <span className="rounded-full bg-[var(--editorial-accent-soft)] px-1.5 py-0.5 text-xs font-semibold tabular-nums leading-none text-[var(--editorial-accent)]">
            {activeFilterCount}
          </span>
        )}
      </Button>

      <Button
        type="button"
        variant="outline"
        role="menuitem"
        data-bubble-action="sources"
        onClick={() => onExecute("sources")}
        className={cn(
          "h-10 gap-2 rounded-full border-border bg-card/95 px-3.5 text-xs font-medium text-foreground shadow-lg backdrop-blur-md transition-[transform,background-color,color] duration-150 ease-out motion-reduce:transition-none cursor-pointer",
          isSourcesOpen &&
            "border-[var(--editorial-accent)]/40 text-[var(--editorial-accent)]",
          hoveredAction === "sources" &&
            "scale-105 border-primary bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground"
        )}
      >
        <Rss className="size-4 shrink-0" aria-hidden="true" />
        <span>RSS &amp; Cron</span>
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-xs tabular-nums leading-none text-muted-foreground">
          {sourcesCount}
        </span>
      </Button>
    </div>
  );
}

/**
 * Mobile floating quick-actions pill for `/news`, matching `FloatingMenuBubble` edge-docking
 * physics while expanding a vertical pill stack on press-and-hold (glide to select) or tap.
 */
export function NewsActionsBubble({
  visible = true,
  sourcesCount,
  activeFilterCount,
  isFilterOpen,
  isSourcesOpen,
  onToggleFilterOpen,
  onOpenSources,
}: NewsActionsBubbleProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<SavedBubblePos>({
    side: DEFAULT_SIDE,
    edge: DEFAULT_EDGE,
    offsetY: DEFAULT_OFFSET_Y,
  });
  const appliedOffsetRef = useRef<number | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const lastGestureEndAtRef = useRef(0);

  const [isOpen, setIsOpen] = useState(false);
  const [side, setSide] = useState<"left" | "right">(DEFAULT_SIDE);
  const [stackDirection, setStackDirection] = useState<"up" | "down">("up");
  const [hoveredAction, setHoveredAction] = useState<ActionId | null>(null);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const syncStackPlacement = useCallback(() => {
    const el = wrapRef.current;
    setSide(posRef.current.side);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.height > 0 && rect.top < TOP_STACK_FLIP_PX) {
      setStackDirection("down");
    } else {
      setStackDirection("up");
    }
  }, []);

  const openMenu = useCallback(() => {
    syncStackPlacement();
    setHoveredAction(null);
    setIsOpen(true);
  }, [syncStackPlacement]);

  const closeMenu = useCallback(() => {
    setIsOpen(false);
    setHoveredAction(null);
  }, []);

  const executeAction = useCallback(
    (actionId: ActionId) => {
      closeMenu();
      if (actionId === "filter") {
        onToggleFilterOpen();
      } else if (actionId === "sources") {
        onOpenSources();
      }
    },
    [closeMenu, onOpenSources, onToggleFilterOpen]
  );

  if (!visible && isOpen) {
    setIsOpen(false);
    setHoveredAction(null);
  }

  useEffect(() => {
    return () => clearHoldTimer();
  }, [clearHoldTimer]);

  useEffect(() => {
    if (!visible) return;
    const el = wrapRef.current;
    if (!el) return;

    const initial = readSavedPos();
    posRef.current = initial;
    applyDockedPosition(el, initial);
    appliedOffsetRef.current = resolveClampedOffsetY(initial, el);

    const handleViewportResize = () => {
      if (dragRef.current) return;
      const node = wrapRef.current;
      if (!node) return;
      const clampedOffset = resolveClampedOffsetY(posRef.current, node);
      if (clampedOffset !== appliedOffsetRef.current) {
        applyDockedPosition(node, posRef.current);
        appliedOffsetRef.current = clampedOffset;
      }
    };

    window.addEventListener("resize", handleViewportResize, { passive: true });
    return () => window.removeEventListener("resize", handleViewportResize);
  }, [visible]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeMenu, isOpen]);

  if (!visible) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-bubble-menu]")) return;

    const el = wrapRef.current;
    if (!el) return;

    e.stopPropagation();
    el.dataset.active = "true";

    const rect = el.getBoundingClientRect();
    const pointerId = e.pointerId;
    const state: DragState = {
      pointerId,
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
      openedByHold: false,
    };
    dragRef.current = state;

    clearHoldTimer();
    if (!isOpen) {
      holdTimerRef.current = window.setTimeout(() => {
        const activeDrag = dragRef.current;
        if (
          !activeDrag ||
          activeDrag.pointerId !== pointerId ||
          activeDrag.dragging
        )
          return;
        activeDrag.openedByHold = true;
        try {
          el.setPointerCapture?.(pointerId);
        } catch {
          // Ignore synthetic or already-released pointer
        }
        openMenu();
      }, HOLD_OPEN_MS);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = wrapRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !el) return;

    // When hold-opened (or already open without dragging), gliding the finger highlights action pills
    if (drag.openedByHold) {
      const hitAction = resolveActionAtPoint(
        menuRef.current,
        e.clientX,
        e.clientY
      );
      setHoveredAction((prev) => (prev === hitAction ? prev : hitAction));
      return;
    }

    const rawDx = e.clientX - drag.startClientX;
    const rawDy = e.clientY - drag.startClientY;

    if (!drag.dragging) {
      if (Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) return;
      clearHoldTimer();
      drag.dragging = true;
      el.dataset.dragging = "true";
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic or already-released pointer
      }
      if (isOpen) closeMenu();
    }

    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    drag.velocityX = (e.clientX - drag.lastX) / dt;
    drag.lastX = e.clientX;
    drag.lastTime = now;

    const { minX, maxX, minY, maxY } = getViewportBounds(el);
    const nextLeft = clamp(drag.startLeft + rawDx, minX, maxX);
    const nextTop = clamp(drag.startTop + rawDy, minY, maxY);
    drag.currentLeft = nextLeft;
    drag.currentTop = nextTop;

    el.style.transition = "none";
    el.style.transform = `translate3d(${nextLeft - drag.startLeft}px, ${nextTop - drag.startTop}px, 0)`;
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    clearHoldTimer();
    const drag = dragRef.current;
    const el = wrapRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;

    releaseBubblePointer(el, e.pointerId, isOpen || drag.openedByHold);

    if (drag.openedByHold) {
      lastGestureEndAtRef.current = performance.now();
      const hitAtUp =
        e.type === "pointerup"
          ? resolveActionAtPoint(menuRef.current, e.clientX, e.clientY)
          : null;
      const releasedAction =
        hitAtUp ?? (e.type === "pointerup" ? hoveredAction : null);
      if (releasedAction) {
        if (el) {
          el.dataset.active = "false";
        }
        executeAction(releasedAction);
      }
      return;
    }

    if (!drag.dragging || !el) return;
    lastGestureEndAtRef.current = performance.now();
    el.dataset.active = "false";

    const nextPos = computeSettledPos(el, drag);
    posRef.current = nextPos;
    setSide(nextPos.side);
    writeSavedPos(nextPos);
    appliedOffsetRef.current = resolveClampedOffsetY(nextPos, el);
    animateSettledDock(el, drag, nextPos);
  };

  const hasStatusIndicator = activeFilterCount > 0;

  return (
    <>
      {isOpen && (
        <div
          aria-hidden="true"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onClick={closeMenu}
          className="fixed inset-0 z-30 touch-none bg-foreground/15 backdrop-blur-xs lg:hidden"
        />
      )}

      <div
        ref={wrapRef}
        data-floating-bubble="true"
        data-active={isOpen ? "true" : "false"}
        data-dragging="false"
        onContextMenu={(e) => e.preventDefault()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        className="news-no-touch-callout group fixed z-40 touch-none select-none opacity-0 lg:hidden"
      >
        {isOpen && (
          <BubbleQuickMenu
            menuRef={menuRef}
            side={side}
            stackDirection={stackDirection}
            hoveredAction={hoveredAction}
            activeFilterCount={activeFilterCount}
            isFilterOpen={isFilterOpen}
            isSourcesOpen={isSourcesOpen}
            sourcesCount={sourcesCount}
            onExecute={executeAction}
          />
        )}

        <Button
          type="button"
          variant="outline"
          aria-label="Công cụ News"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          onClick={() => {
            if (performance.now() - lastGestureEndAtRef.current < 350) {
              return;
            }
            if (isOpen) {
              closeMenu();
            } else {
              openMenu();
            }
          }}
          className="relative h-11 cursor-grab gap-2 rounded-full border-border bg-card/95 pl-2 pr-3.5 text-foreground shadow-lg backdrop-blur-md transition-[transform,box-shadow,background-color] duration-150 hover:bg-card active:scale-95 group-data-[dragging=true]:scale-105 group-data-[dragging=true]:cursor-grabbing group-data-[dragging=true]:border-primary/40 group-data-[dragging=true]:shadow-xl"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-foreground">
            {isOpen ? (
              <X className="size-4" strokeWidth={2.25} aria-hidden="true" />
            ) : (
              <SlidersHorizontal
                className="size-3.5"
                strokeWidth={2.25}
                aria-hidden="true"
              />
            )}
          </span>
          <span className="whitespace-nowrap text-xs font-semibold tracking-tight">
            Công cụ
          </span>
          {!isOpen && hasStatusIndicator && (
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full bg-[var(--editorial-accent)]"
            />
          )}
        </Button>
      </div>
    </>
  );
}
