import { useEffect } from "react";
import type { NewsFeedView, NewsItemDto } from "@/lib/news/schemas";
import { isEditableTarget, TAB_VIEWS } from "../news-feed-constants";

interface UseNewsFeedShortcutsOptions {
  isModalOpen: boolean;
  isShortcutsOpen?: boolean;
  selectedItem: NewsItemDto | null;
  busyItemId: string | null;
  onOpenPaste: () => void;
  onNavigate: (offset: 1 | -1) => void;
  onToggleSave: (item: NewsItemDto) => void;
  onDismiss?: (item: NewsItemDto) => void;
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
  if (/^[1-5]$/.test(key) && opts.onSelectView) {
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
  selectedItem,
  busyItemId,
  onOpenPaste,
  onNavigate,
  onToggleSave,
  onDismiss,
  onOpenExternal,
  onFocusSearch,
  onSelectView,
  onToggleShortcutsHelp,
}: UseNewsFeedShortcutsOptions) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isModalOpen || isEditableTarget(e.target)) {
        return;
      }
      if (dispatchModalAndSearchShortcut(e, isShortcutsOpen, onToggleShortcutsHelp, onFocusSearch)) {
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
    isShortcutsOpen,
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
