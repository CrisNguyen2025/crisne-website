import { useEffect, useRef } from "react";
import type { NewsFeedView, NewsItemDto } from "@/lib/news/schemas";
import { isEditableTarget, TAB_VIEWS } from "../news-feed-constants";

/** How long the second ↓ or ↑ has to follow the first one. */
export const DOUBLE_ARROW_MS = 1_000;

export type DoubleArrowKey = "ArrowDown" | "ArrowUp";

interface ArmedArrow {
  key: DoubleArrowKey;
  itemId: string;
  at: number;
}

interface UseNewsFeedShortcutsOptions {
  isModalOpen: boolean;
  isShortcutsOpen?: boolean;
  /** Reader is on screen; Left/Right only page through items while it is. */
  isReaderOpen: boolean;
  selectedItem: NewsItemDto | null;
  busyItemId: string | null;
  onOpenPaste: () => void;
  onNavigate: (offset: 1 | -1) => void;
  onToggleSave: (item: NewsItemDto) => void;
  onDismiss?: (item: NewsItemDto) => void;
  /** Saves only; unlike onToggleSave it never unsaves. */
  onSave?: (item: NewsItemDto) => void;
  /** Called on the first ↓ or ↑, to tell the Owner what a second one does. */
  onArmArrow?: (key: DoubleArrowKey) => void;
  onOpenExternal?: (item: NewsItemDto) => void;
  onFocusSearch?: () => void;
  onSelectView?: (view: NewsFeedView) => void;
  onToggleShortcutsHelp?: () => void;
}

function openSafeExternalUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    window.open(parsed.toString(), "_blank", "noopener,noreferrer");
    return true;
  } catch {
    return false;
  }
}

/** Menus keep their own arrow keys, and a dialog above the reader must not page the item behind it. */
function isArrowKeyTaken(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest('[role="menu"], [focusgroup]')) return true;
  return document.querySelector('[aria-modal="true"]:not([data-swipe-drawer])') !== null;
}

function getArrowOffset(e: KeyboardEvent): 1 | -1 | null {
  if (e.shiftKey || e.defaultPrevented) return null;
  if (e.key === "ArrowRight") return 1;
  if (e.key === "ArrowLeft") return -1;
  return null;
}

type DoubleArrowOptions = Pick<
  UseNewsFeedShortcutsOptions,
  "isReaderOpen" | "selectedItem" | "busyItemId" | "onDismiss" | "onSave" | "onArmArrow"
>;

/** What pressing this arrow twice would do to the open item; null while there is nothing to do. */
function getDoubleArrowAction(
  e: KeyboardEvent,
  key: DoubleArrowKey,
  opts: DoubleArrowOptions
): { item: NewsItemDto; run: (item: NewsItemDto) => void } | null {
  const item = opts.selectedItem;
  // defaultPrevented is not checked: the narrow drawer cancels ↑/↓ to lock the page behind it
  if (e.shiftKey || !opts.isReaderOpen || !item || isArrowKeyTaken(e.target)) return null;
  if (opts.busyItemId === item.id) return null;
  const isDismissed = item.reviewStatus === "dismissed";
  const run = key === "ArrowDown" ? opts.onDismiss : opts.onSave;
  const isDone = key === "ArrowDown" ? isDismissed : item.isSaved && !isDismissed;
  return run && !isDone ? { item, run } : null;
}

/**
 * ↓ pressed twice skips the open item, ↑ pressed twice saves it.
 * The first press is left alone so it still scrolls the article.
 */
function handleDoubleArrow(
  e: KeyboardEvent,
  key: DoubleArrowKey,
  armed: { current: ArmedArrow | null },
  opts: DoubleArrowOptions
): void {
  // A held key repeats: that is scrolling, not two presses
  if (e.repeat) return;
  const action = getDoubleArrowAction(e, key, opts);
  const first = armed.current;
  armed.current = null;
  if (!action) return;
  const { item, run } = action;
  if (first?.key === key && first.itemId === item.id && Date.now() - first.at <= DOUBLE_ARROW_MS) {
    e.preventDefault();
    run(item);
    return;
  }
  armed.current = { key, itemId: item.id, at: Date.now() };
  opts.onArmArrow?.(key);
}

function dispatchModalAndSearchShortcut(
  e: KeyboardEvent,
  isShortcutsOpen: boolean,
  onToggleShortcutsHelp?: () => void,
  onFocusSearch?: () => void
): boolean {
  if (e.key === "?") {
    onToggleShortcutsHelp?.();
    return Boolean(onToggleShortcutsHelp);
  }
  if (isShortcutsOpen) return true;
  if (e.key === "/") {
    onFocusSearch?.();
    return Boolean(onFocusSearch);
  }
  return false;
}

function handleSelectedItemShortcut(
  key: string,
  selectedItem: NewsItemDto,
  busyItemId: string | null,
  opts: Pick<
    UseNewsFeedShortcutsOptions,
    "onToggleSave" | "onDismiss" | "onOpenExternal"
  >
): boolean {
  const canMutate = busyItemId !== selectedItem.id;
  if (key === "s" && canMutate) {
    opts.onToggleSave(selectedItem);
    return true;
  }
  if (key === "x" && canMutate && opts.onDismiss) {
    opts.onDismiss(selectedItem);
    return true;
  }
  if (key === "o" && opts.onOpenExternal) {
    if (openSafeExternalUrl(selectedItem.canonicalUrl)) {
      opts.onOpenExternal(selectedItem);
    }
    return true;
  }
  return false;
}

function dispatchNewsItemShortcut(
  key: string,
  opts: Pick<
    UseNewsFeedShortcutsOptions,
    "selectedItem" | "busyItemId" | "onOpenPaste" | "onNavigate" | "onToggleSave" | "onDismiss" | "onOpenExternal" | "onSelectView"
  >
): boolean {
  if (key === "n") {
    opts.onOpenPaste();
    return true;
  }
  if (key === "j" || key === "k") {
    opts.onNavigate(key === "j" ? 1 : -1);
    return true;
  }
  if (opts.selectedItem && handleSelectedItemShortcut(key, opts.selectedItem, opts.busyItemId, opts)) {
    return true;
  }
  if (/^[1-4]$/.test(key) && opts.onSelectView) {
    const targetTab = TAB_VIEWS[Number(key) - 1];
    if (targetTab) {
      opts.onSelectView(targetTab.id);
      return true;
    }
  }
  return false;
}

export function useNewsFeedShortcuts({
  isModalOpen,
  isShortcutsOpen = false,
  isReaderOpen,
  selectedItem,
  busyItemId,
  onOpenPaste,
  onNavigate,
  onToggleSave,
  onDismiss,
  onSave,
  onArmArrow,
  onOpenExternal,
  onFocusSearch,
  onSelectView,
  onToggleShortcutsHelp,
}: UseNewsFeedShortcutsOptions) {
  // A ref, so the first press survives the listener being re-attached
  const armedArrowRef = useRef<ArmedArrow | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isModalOpen || isEditableTarget(e.target)) {
        return;
      }
      if (dispatchModalAndSearchShortcut(e, isShortcutsOpen, onToggleShortcutsHelp, onFocusSearch)) {
        e.preventDefault();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        handleDoubleArrow(e, e.key, armedArrowRef, {
          isReaderOpen,
          selectedItem,
          busyItemId,
          onDismiss,
          onSave,
          onArmArrow,
        });
        return;
      }
      // Any other key ends the pair
      armedArrowRef.current = null;
      const arrowOffset = getArrowOffset(e);
      if (arrowOffset !== null) {
        if (!isReaderOpen || isArrowKeyTaken(e.target)) return;
        onNavigate(arrowOffset);
        e.preventDefault();
        return;
      }
      const handled = dispatchNewsItemShortcut(e.key.toLowerCase(), {
        selectedItem,
        busyItemId,
        onOpenPaste,
        onNavigate,
        onToggleSave,
        onDismiss,
        onOpenExternal,
        onSelectView,
      });
      if (handled) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    busyItemId,
    isModalOpen,
    isReaderOpen,
    isShortcutsOpen,
    onArmArrow,
    onDismiss,
    onFocusSearch,
    onNavigate,
    onOpenExternal,
    onOpenPaste,
    onSave,
    onSelectView,
    onToggleSave,
    onToggleShortcutsHelp,
    selectedItem,
  ]);
}
