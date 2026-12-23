import { useEffect, useRef } from "react";
import type { NewsFeedView, NewsItemDto } from "@/lib/news/schemas";
import { isEditableTarget, TAB_VIEWS } from "../news-feed-constants";

/** How long the second ↓ has to follow the first one. */
export const DOUBLE_ARROW_MS = 1_000;

interface ArmedDismiss {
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
  /** Called on the first ↓, to tell the Owner that a second one skips the item. */
  onArmDismiss?: () => void;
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

/** The item that ↓↓ would skip now; null while the arrow keys belong to something else. */
function getArrowDismissTarget(
  e: KeyboardEvent,
  opts: Pick<UseNewsFeedShortcutsOptions, "isReaderOpen" | "selectedItem" | "busyItemId" | "onDismiss">
): NewsItemDto | null {
  const item = opts.selectedItem;
  // A held key repeats: that is scrolling, not two presses
  if (e.shiftKey || e.defaultPrevented || e.repeat || !opts.onDismiss) return null;
  if (!opts.isReaderOpen || !item || isArrowKeyTaken(e.target)) return null;
  return item.reviewStatus === "dismissed" || opts.busyItemId === item.id ? null : item;
}

/**
 * ↓ pressed twice skips the open item. The first press is left alone so it still scrolls the article.
 */
function handleArrowDown(
  e: KeyboardEvent,
  armed: { current: ArmedDismiss | null },
  opts: Pick<
    UseNewsFeedShortcutsOptions,
    "isReaderOpen" | "selectedItem" | "busyItemId" | "onDismiss" | "onArmDismiss"
  >
): void {
  if (e.repeat) return;
  const item = getArrowDismissTarget(e, opts);
  if (!item) {
    armed.current = null;
    return;
  }
  const first = armed.current;
  if (first && first.itemId === item.id && Date.now() - first.at <= DOUBLE_ARROW_MS) {
    armed.current = null;
    e.preventDefault();
    opts.onDismiss?.(item);
    return;
  }
  armed.current = { itemId: item.id, at: Date.now() };
  opts.onArmDismiss?.();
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
  onArmDismiss,
  onOpenExternal,
  onFocusSearch,
  onSelectView,
  onToggleShortcutsHelp,
}: UseNewsFeedShortcutsOptions) {
  // A ref, so the first press survives the listener being re-attached
  const armedDismissRef = useRef<ArmedDismiss | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isModalOpen || isEditableTarget(e.target)) {
        return;
      }
      if (dispatchModalAndSearchShortcut(e, isShortcutsOpen, onToggleShortcutsHelp, onFocusSearch)) {
        e.preventDefault();
        return;
      }
      if (e.key === "ArrowDown") {
        handleArrowDown(e, armedDismissRef, {
          isReaderOpen,
          selectedItem,
          busyItemId,
          onDismiss,
          onArmDismiss,
        });
        return;
      }
      // Any other key ends the pair
      armedDismissRef.current = null;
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
    onArmDismiss,
    onDismiss,
    onFocusSearch,
    onNavigate,
    onOpenExternal,
    onOpenPaste,
    onSelectView,
    onToggleSave,
    onToggleShortcutsHelp,
    selectedItem,
  ]);
}
