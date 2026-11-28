"use client";

import React, { useState } from "react";
import { Bookmark, BookmarkCheck, Inbox, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsItemDto } from "@/lib/news/schemas";

interface NewsDecisionBarProps {
  item: NewsItemDto;
  isBusy?: boolean;
  onToggleSave: (item: NewsItemDto) => void;
  onReopen: (item: NewsItemDto) => void;
}

const OUTLINE =
  "h-10 flex-1 shrink-0 gap-1.5 px-3 text-sm font-medium text-foreground transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out cursor-pointer sm:h-9 sm:flex-initial sm:justify-start";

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

/** Decision bar pinned to the bottom of the reader panel. */
export function NewsDecisionBar({
  item,
  isBusy = false,
  onToggleSave,
  onReopen,
}: NewsDecisionBarProps) {
  const [activeAction, setActiveAction] = useState<"save" | "reopen" | null>(null);
  const currentAction = isBusy ? activeAction : null;
  const isDismissed = item.reviewStatus === "dismissed";
  const isSavedActive = item.isSaved && !isDismissed;
  const saveIcon = isSavedActive ? BookmarkCheck : Bookmark;

  return (
    <div className="shrink-0 border-t border-border/80 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto flex w-full max-w-180 flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={isBusy}
          onClick={() => {
            setActiveAction("save");
            onToggleSave(item);
          }}
          className={isSavedActive ? SAVED_BTN : OUTLINE}
        >
          <ActionButtonIcon
            isLoading={currentAction === "save"}
            popOnActive={isSavedActive}
            icon={saveIcon}
          />
          {isSavedActive ? "Đã lưu" : "Lưu"}
        </Button>

        {isDismissed && (
          <Button
            type="button"
            variant="outline"
            disabled={isBusy}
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

        <span className="ml-auto hidden text-xs text-muted-foreground lg:inline">
          <kbd className="font-mono">S</kbd> lưu · <kbd className="font-mono">J</kbd>/
          <kbd className="font-mono">K</kbd> chuyển bài
        </span>
      </div>
    </div>
  );
}
