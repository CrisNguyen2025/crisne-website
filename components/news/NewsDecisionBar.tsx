"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArchiveRestore,
  Bookmark,
  BookmarkCheck,
  BookPlus,
  ExternalLink,
  Loader2,
  Trash2,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { NewsItemDto } from "@/lib/news/schemas";
import { cn } from "@/lib/utils";

export type NewsSaveStage = "saving" | "confirmed" | "exiting";
export type NewsDismissStage = "dismissing" | "exiting";

interface NewsDecisionBarProps {
  item: NewsItemDto;
  isBusy?: boolean;
  isDeleting?: boolean;
  saveStage?: NewsSaveStage | null;
  saveTarget?: boolean;
  dismissStage?: NewsDismissStage | null;
  showDismissStatus?: boolean;
  onToggleSave: (item: NewsItemDto) => void;
  onUnarchive?: (item: NewsItemDto) => void;
  onDelete: (item: NewsItemDto) => void;
  /** Long-press (or context menu) on the save button offers "→ Đưa vào Lesson" for a ready, saved, unarchived item */
  onSendToLesson?: (item: NewsItemDto) => void;
  /** Safe http(s) link to the source; adds "Mở nguồn gốc" to the long-press menu */
  externalHref?: string;
  /** Called when "Mở nguồn gốc" is opened (marks the item read) */
  onOpenExternal?: (item: NewsItemDto) => void;
}

const OUTLINE =
  "h-10 w-full gap-1.5 px-3 text-sm font-medium text-foreground transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out cursor-pointer sm:h-8 sm:w-auto sm:justify-start sm:text-xs";

const SAVING_BTN =
  "h-10 w-full gap-1.5 border-[var(--status-known-border)] bg-[var(--status-known-bg)]/60 px-3 text-sm font-medium text-[var(--status-known)] transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-200 ease-out cursor-wait sm:h-8 sm:w-auto sm:justify-start sm:text-xs";

const SAVED_BTN =
  "h-10 w-full gap-1.5 border-[var(--status-known-border)] bg-[var(--status-known-bg)] px-3 text-sm font-medium text-[var(--status-known)] shadow-2xs transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-200 ease-out hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)] hover:opacity-90 cursor-pointer sm:h-8 sm:w-auto sm:justify-start sm:text-xs";

const DELETE_OUTLINE =
  "h-10 w-full gap-1.5 border-destructive/30 px-3 text-sm font-medium text-destructive transition-[background-color,border-color,color,transform] duration-150 hover:bg-destructive/10 hover:text-destructive cursor-pointer sm:h-8 sm:w-auto sm:text-xs";

const DELETE_CONFIRM_RESET_MS = 4_000;
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_TOLERANCE_PX = 10;

const MENU_ITEM =
  "min-h-12 w-full justify-start gap-2 rounded-lg px-3 text-sm font-medium text-foreground cursor-pointer";

function ActionButtonIcon({
  isLoading,
  popOnActive = false,
  icon: Icon,
}: {
  isLoading: boolean;
  popOnActive?: boolean;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
}) {
  return isLoading ? (
    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
  ) : (
    <Icon className={popOnActive ? "size-4 animate-save-icon-pop" : "size-4"} aria-hidden="true" />
  );
}

/** True once the item has left the inbox: saved by the Owner or dismissed. */
export function isNewsItemDone(item: NewsItemDto): boolean {
  return item.isSaved || item.reviewStatus === "dismissed";
}

function buildSaveButtonProps(
  targetSaved: boolean,
  isLoading: boolean,
  label: string,
  className: string,
  popOnActive: boolean
) {
  return {
    label,
    className,
    isLoading,
    popOnActive,
    icon: targetSaved ? BookmarkCheck : Bookmark,
  };
}

function resolveSaveButtonState(
  saveStage: NewsSaveStage | null,
  targetSaved: boolean,
  isSavedActive: boolean,
  isArchived: boolean,
  isFallbackBusy: boolean
) {
  if (isArchived) {
    return {
      label: "Đưa lại Đã lưu",
      className: OUTLINE,
      isLoading: isFallbackBusy,
      popOnActive: false,
      icon: ArchiveRestore,
    };
  }
  if (saveStage === "saving") {
    return buildSaveButtonProps(
      targetSaved,
      true,
      targetSaved ? "Đang lưu..." : "Đang bỏ lưu...",
      targetSaved ? SAVING_BTN : OUTLINE,
      false
    );
  }
  if (saveStage) {
    return buildSaveButtonProps(
      targetSaved,
      false,
      targetSaved ? "Đã lưu" : "Đã bỏ lưu",
      targetSaved ? SAVED_BTN : OUTLINE,
      targetSaved
    );
  }
  return buildSaveButtonProps(
    isSavedActive,
    isFallbackBusy,
    isSavedActive ? "Đã lưu" : "Lưu",
    isSavedActive ? SAVED_BTN : OUTLINE,
    isSavedActive
  );
}

/** Decision bar pinned to the bottom of the reader panel: 50/50 fit width on mobile ([Lưu/Đã lưu] + [Xoá]). */
export function NewsDecisionBar({
  item,
  isBusy = false,
  isDeleting = false,
  saveStage = null,
  saveTarget,
  dismissStage = null,
  showDismissStatus = false,
  onToggleSave,
  onUnarchive,
  onDelete,
  onSendToLesson,
  externalHref,
  onOpenExternal,
}: NewsDecisionBarProps) {
  const [activeAction, setActiveAction] = useState<"save" | "unarchive" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pressTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  // Set only when the long-press timer fires, so the click that follows the release does not toggle save
  const didLongPressRef = useRef(false);

  useEffect(() => {
    if (!confirmDelete || isDeleting) return;
    const timer = window.setTimeout(() => setConfirmDelete(false), DELETE_CONFIRM_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [confirmDelete, isDeleting]);

  useEffect(() => () => {
    if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const closeAndRefocus = () => {
      setIsMenuOpen(false);
      saveButtonRef.current?.focus();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAndRefocus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || saveButtonRef.current?.contains(target)) return;
      setIsMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isMenuOpen]);

  const currentAction = isBusy ? activeAction : null;
  const isDismissed = item.reviewStatus === "dismissed";
  const isArchived = !isDismissed && item.isSaved && item.archivedAt !== null;
  const isSavedActive = item.isSaved && !isDismissed && !isArchived;
  const isLocked = isBusy || isDeleting || Boolean(saveStage) || Boolean(dismissStage);
  const effectiveTarget = saveTarget ?? !isSavedActive;
  const saveButton = resolveSaveButtonState(
    saveStage,
    effectiveTarget,
    isSavedActive,
    isArchived,
    currentAction === "save" || currentAction === "unarchive"
  );

  const canSendToLesson =
    Boolean(onSendToLesson) &&
    isSavedActive &&
    item.ingestStatus === "ready" &&
    item.archivedAt === null;

  const clearPressTimer = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    didLongPressRef.current = false;
    // Secondary buttons go through onContextMenu instead
    if (!canSendToLesson || isLocked || event.button > 0) return;
    clearPressTimer();
    pressStartRef.current = { x: event.clientX, y: event.clientY };
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      didLongPressRef.current = true;
      navigator.vibrate?.(10);
      setIsMenuOpen(true);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const start = pressStartRef.current;
    if (!start) return;
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (moved > LONG_PRESS_MOVE_TOLERANCE_PX) clearPressTimer();
  };

  // Right click, the Menu key and Shift+F10; Android Chrome also fires it on long-press (iOS Safari does not)
  const handleContextMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!canSendToLesson || isLocked) return;
    event.preventDefault();
    clearPressTimer();
    setIsMenuOpen(true);
  };

  const handleSaveClick = () => {
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    handlePrimaryClick();
  };

  const handleMenuSelect = (action: (target: NewsItemDto) => void) => {
    setIsMenuOpen(false);
    action(item);
  };

  const handlePrimaryClick = () => {
    setConfirmDelete(false);
    if (isArchived && onUnarchive) {
      setActiveAction("unarchive");
      onUnarchive(item);
      return;
    }
    setActiveAction("save");
    onToggleSave(item);
  };

  return (
    <div className="shrink-0 border-t border-border/80 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-7 sm:py-2">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-2 sm:flex-row sm:items-center">
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <div className="relative w-full sm:w-auto">
            <Button
              ref={saveButtonRef}
              type="button"
              variant="outline"
              disabled={isLocked}
              onClick={handleSaveClick}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={clearPressTimer}
              onPointerCancel={clearPressTimer}
              onPointerLeave={clearPressTimer}
              onContextMenu={handleContextMenu}
              aria-haspopup={canSendToLesson ? "menu" : undefined}
              aria-expanded={canSendToLesson ? isMenuOpen : undefined}
              aria-description={canSendToLesson ? "Nhấn giữ để đưa vào Lesson" : undefined}
              className={cn(
                saveButton.className,
                canSendToLesson && "select-none [-webkit-touch-callout:none]"
              )}
            >
              <ActionButtonIcon
                isLoading={saveButton.isLoading}
                popOnActive={saveButton.popOnActive}
                icon={saveButton.icon}
              />
              {saveButton.label}
            </Button>

            {isMenuOpen && canSendToLesson && (
              <div
                ref={menuRef}
                role="menu"
                aria-label="Tuỳ chọn bài đã lưu"
                className="absolute bottom-full left-0 z-10 mb-2 w-60 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-md motion-safe:animate-in motion-safe:fade-in duration-150"
              >
                <Button
                  type="button"
                  variant="ghost"
                  role="menuitem"
                  onClick={() => onSendToLesson && handleMenuSelect(onSendToLesson)}
                  className={MENU_ITEM}
                >
                  <BookPlus className="size-4" aria-hidden="true" />
                  <span>→ Đưa vào Lesson</span>
                </Button>
                {externalHref && (
                  <a
                    role="menuitem"
                    href={externalHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      setIsMenuOpen(false);
                      onOpenExternal?.(item);
                    }}
                    className={cn(buttonVariants({ variant: "ghost" }), MENU_ITEM)}
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                    <span>Mở nguồn gốc</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {confirmDelete ? (
            <div className="grid w-full grid-cols-[auto_1fr] gap-1.5 sm:flex sm:w-auto sm:items-center motion-safe:animate-in motion-safe:fade-in duration-150">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLocked}
                onClick={() => setConfirmDelete(false)}
                className="h-10 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer sm:h-8"
              >
                Huỷ
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={isLocked}
                onClick={() => onDelete(item)}
                className="h-10 w-full gap-1 bg-destructive px-2.5 text-xs font-medium text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground cursor-pointer sm:h-8 sm:w-auto sm:px-3"
              >
                {isDeleting ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="size-3.5" aria-hidden="true" />
                )}
                <span>Xác nhận xoá</span>
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={isLocked}
              onClick={() => setConfirmDelete(true)}
              className={DELETE_OUTLINE}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              <span>Xoá</span>
            </Button>
          )}
        </div>

        {showDismissStatus ? (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center justify-end gap-1.5 text-xs font-medium text-muted-foreground sm:ml-auto motion-safe:animate-in motion-safe:fade-in duration-150"
          >
            <Loader2 className="size-3.5 animate-spin text-destructive" aria-hidden="true" />
            <span>Đang bỏ qua...</span>
          </span>
        ) : (
          <span className="ml-auto hidden text-xs text-muted-foreground lg:inline">
            <kbd className="font-mono">S</kbd> lưu · <kbd className="font-mono">J</kbd>/
            <kbd className="font-mono">K</kbd> chuyển bài
          </span>
        )}
      </div>
    </div>
  );
}
