"use client";

import React, { useState } from "react";
import { Bookmark, BookmarkCheck, Inbox, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsItemDto } from "@/lib/news/schemas";

export type NewsSaveStage = "saving" | "confirmed" | "exiting";
export type NewsDismissStage = "dismissing" | "exiting";

interface NewsDecisionBarProps {
  item: NewsItemDto;
  isBusy?: boolean;
  saveStage?: NewsSaveStage | null;
  saveTarget?: boolean;
  dismissStage?: NewsDismissStage | null;
  showDismissStatus?: boolean;
  onToggleSave: (item: NewsItemDto) => void;
  onReopen: (item: NewsItemDto) => void;
}

const OUTLINE =
  "h-10 flex-1 shrink-0 gap-1.5 px-3 text-sm font-medium text-foreground transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out cursor-pointer sm:h-9 sm:flex-initial sm:justify-start";

const SAVING_BTN =
  "h-10 flex-1 shrink-0 gap-1.5 border-[var(--status-known-border)] bg-[var(--status-known-bg)]/60 px-3 text-sm font-medium text-[var(--status-known)] transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-200 ease-out cursor-wait sm:h-9 sm:flex-initial sm:justify-start";

const SAVED_BTN =
  "h-10 flex-1 shrink-0 gap-1.5 border-[var(--status-known-border)] bg-[var(--status-known-bg)] px-3 text-sm font-medium text-[var(--status-known)] shadow-2xs transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-200 ease-out hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)] hover:opacity-90 cursor-pointer sm:h-9 sm:flex-initial sm:justify-start";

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
  isFallbackBusy: boolean
) {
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

/** Decision bar pinned to the bottom of the reader panel. */
export function NewsDecisionBar({
  item,
  isBusy = false,
  saveStage = null,
  saveTarget,
  dismissStage = null,
  showDismissStatus = false,
  onToggleSave,
  onReopen,
}: NewsDecisionBarProps) {
  const [activeAction, setActiveAction] = useState<"save" | "reopen" | null>(null);
  const currentAction = isBusy ? activeAction : null;
  const isDismissed = item.reviewStatus === "dismissed";
  const isSavedActive = item.isSaved && !isDismissed;
  const isLocked = isBusy || Boolean(saveStage) || Boolean(dismissStage);
  const effectiveTarget = saveTarget ?? !isSavedActive;
  const saveButton = resolveSaveButtonState(
    saveStage,
    effectiveTarget,
    isSavedActive,
    currentAction === "save"
  );

  return (
    <div className="shrink-0 border-t border-border/80 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto flex w-full max-w-180 flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={isLocked}
          onClick={() => {
            setActiveAction("save");
            onToggleSave(item);
          }}
          className={saveButton.className}
        >
          <ActionButtonIcon
            isLoading={saveButton.isLoading}
            popOnActive={saveButton.popOnActive}
            icon={saveButton.icon}
          />
          {saveButton.label}
        </Button>

        {isDismissed && (
          <Button
            type="button"
            variant="outline"
            disabled={isLocked}
            onClick={() => {
              setActiveAction("reopen");
              onReopen(item);
            }}
            className={OUTLINE}
          >
            <ActionButtonIcon isLoading={currentAction === "reopen"} icon={Inbox} />
            Đưa lại Chờ xử lý
          </Button>
        )}

        {showDismissStatus ? (
          <span
            role="status"
            aria-live="polite"
            className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground motion-safe:animate-in motion-safe:fade-in duration-150"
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
