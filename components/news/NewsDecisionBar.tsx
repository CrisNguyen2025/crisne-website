"use client";

import React, { useEffect, useState } from "react";
import { ArchiveRestore, Bookmark, BookmarkCheck, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsItemDto } from "@/lib/news/schemas";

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
}

const OUTLINE =
  "h-10 w-full gap-1.5 px-3 text-sm font-medium text-foreground transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out cursor-pointer sm:h-9 sm:w-auto sm:justify-start";

const SAVING_BTN =
  "h-10 w-full gap-1.5 border-[var(--status-known-border)] bg-[var(--status-known-bg)]/60 px-3 text-sm font-medium text-[var(--status-known)] transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-200 ease-out cursor-wait sm:h-9 sm:w-auto sm:justify-start";

const SAVED_BTN =
  "h-10 w-full gap-1.5 border-[var(--status-known-border)] bg-[var(--status-known-bg)] px-3 text-sm font-medium text-[var(--status-known)] shadow-2xs transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-200 ease-out hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)] hover:opacity-90 cursor-pointer sm:h-9 sm:w-auto sm:justify-start";

const DELETE_OUTLINE =
  "h-10 w-full gap-1.5 border-destructive/30 px-3 text-sm font-medium text-destructive transition-[background-color,border-color,color,transform] duration-150 hover:bg-destructive/10 hover:text-destructive cursor-pointer sm:h-9 sm:w-auto";

const DELETE_CONFIRM_RESET_MS = 4_000;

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
}: NewsDecisionBarProps) {
  const [activeAction, setActiveAction] = useState<"save" | "unarchive" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!confirmDelete || isDeleting) return;
    const timer = window.setTimeout(() => setConfirmDelete(false), DELETE_CONFIRM_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [confirmDelete, isDeleting]);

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
    <div className="shrink-0 border-t border-border/80 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto flex w-full max-w-180 flex-col gap-2 sm:flex-row sm:items-center">
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <Button
            type="button"
            variant="outline"
            disabled={isLocked}
            onClick={handlePrimaryClick}
            className={saveButton.className}
          >
            <ActionButtonIcon
              isLoading={saveButton.isLoading}
              popOnActive={saveButton.popOnActive}
              icon={saveButton.icon}
            />
            {saveButton.label}
          </Button>

          {confirmDelete ? (
            <div className="grid w-full grid-cols-[auto_1fr] gap-1.5 sm:flex sm:w-auto sm:items-center motion-safe:animate-in motion-safe:fade-in duration-150">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLocked}
                onClick={() => setConfirmDelete(false)}
                className="h-10 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer sm:h-9"
              >
                Huỷ
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={isLocked}
                onClick={() => onDelete(item)}
                className="h-10 w-full gap-1 bg-destructive px-2.5 text-xs font-medium text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground cursor-pointer sm:h-9 sm:w-auto sm:px-3"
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
