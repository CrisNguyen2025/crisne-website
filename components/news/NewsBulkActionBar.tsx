"use client";

import React, { useEffect, useState } from "react";
import {
  BookmarkCheck,
  CheckCheck,
  EyeOff,
  Loader2,
  RotateCw,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { NewsAgentActions } from "./NewsAgentActions";
import type { NewsItemDto, BulkNewsActionType } from "@/lib/news/schemas";

interface NewsBulkActionBarProps {
  items?: NewsItemDto[];
  view?: string;
  selectedCount: number;
  totalVisibleCount: number;
  isBusy: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onAction: (action: BulkNewsActionType) => void;
}

export function NewsBulkActionBar({
  view,
  items = [],
  selectedCount,
  totalVisibleCount,
  isBusy,
  onSelectAll,
  onClearSelection,
  onAction,
}: NewsBulkActionBarProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!confirmDelete) return;
    const timer = window.setTimeout(() => setConfirmDelete(false), 4_000);
    return () => window.clearTimeout(timer);
  }, [confirmDelete]);

  return (
    <div
      role="region"
      aria-label="Thao tác hàng loạt"
      className="shrink-0 border-t border-border bg-card px-3 py-2.5 sm:px-4"
    >
      {items.length === selectedCount && (
        <NewsAgentActions
          key={items.map((item) => item.id).join(",")}
          items={items}
          busy={isBusy}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-xs">
        <span className="font-medium text-foreground tabular-nums">
          Đã chọn {selectedCount}/{totalVisibleCount}
        </span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isBusy}
            onClick={onSelectAll}
            className="h-6 px-2 text-xs cursor-pointer"
          >
            {totalVisibleCount > 50 ? "Chọn 50 bài đầu" : "Chọn tất cả"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isBusy}
            onClick={onClearSelection}
            aria-label="Thoát chọn nhiều"
            className="h-6 gap-1 px-2 text-xs text-muted-foreground cursor-pointer"
          >
            <X className="size-3" aria-hidden="true" />
            <span>Xong</span>
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={isBusy || selectedCount === 0}
          onClick={() => onAction("save")}
          className="h-8 gap-1 px-2.5 text-xs cursor-pointer"
        >
          {isBusy ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <BookmarkCheck className="size-3.5" />
          )}
          <span>{view === "savedArchived" ? "Đưa lại Đã lưu" : "Lưu"}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={isBusy || selectedCount === 0}
          onClick={() => onAction("mark_read")}
          className="h-8 gap-1 px-2.5 text-xs cursor-pointer"
        >
          <CheckCheck className="size-3.5" aria-hidden="true" />
          <span>Đã đọc</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={isBusy || selectedCount === 0}
          onClick={() =>
            onAction(
              items.some((item) => item.origin === "cron")
                ? "stage_ide"
                : "reingest"
            )
          }
          hidden={
            view === "dismissed" && items.some((item) => item.origin === "cron")
          }
          className="h-8 gap-1 px-2.5 text-xs cursor-pointer"
        >
          <RotateCw className="size-3.5" aria-hidden="true" />
          <span>
            {items.some((item) => item.origin === "cron")
              ? "Lưu vào IDE"
              : "Thử lại"}
          </span>
        </Button>
        {view !== "dismissed" && (
          <>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={isBusy || selectedCount === 0}
              onClick={() => onAction("dismiss")}
              className="h-8 gap-1 px-2.5 text-xs cursor-pointer"
            >
              <EyeOff className="size-3.5" aria-hidden="true" />
              <span>Bỏ qua</span>
            </Button>
            <Button
              type="button"
              variant={confirmDelete ? "destructive" : "outline"}
              size="xs"
              disabled={isBusy || selectedCount === 0}
              onClick={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                setConfirmDelete(false);
                onAction("delete");
              }}
              className="ml-auto h-8 gap-1 px-2.5 text-xs cursor-pointer"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>{confirmDelete ? "Xác nhận xoá?" : "Xoá"}</span>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
