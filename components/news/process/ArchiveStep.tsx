"use client";

import React from "react";
import type { NewsItemDto } from "@/lib/news/schemas";
import { MAX_COMPACT_SUMMARY_LENGTH } from "@/lib/provenance/schemas";
import { resolveDefaultCompactSummary } from "./types";

export interface ArchiveStepProps {
  selectedItems: NewsItemDto[];
  compactByItemId: Record<string, string>;
  onUpdateCompact: (itemId: string, value: string) => void;
}

export function ArchiveStep({ selectedItems, compactByItemId, onUpdateCompact }: ArchiveStepProps) {
  return (
    <div className="space-y-3 px-4 py-4 sm:px-5">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Nén {selectedItems.length} bài tham khảo thành bản Compact đưa sang{" "}
        <strong>Lưu trữ</strong> (không tạo Lesson hay relates).
      </p>
      {selectedItems.map((item) => {
        const value = compactByItemId[item.id] ?? resolveDefaultCompactSummary(item);
        return (
          <div key={item.id} className="space-y-1.5 rounded-2xl border border-border bg-muted/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="line-clamp-1 text-xs font-semibold text-foreground">{item.title}</p>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {value.length}/{MAX_COMPACT_SUMMARY_LENGTH}
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={MAX_COMPACT_SUMMARY_LENGTH}
              aria-label={`Tóm tắt lưu trữ cho ${item.title}`}
              value={value}
              onChange={(e) => onUpdateCompact(item.id, e.target.value)}
              className="w-full rounded-xl border border-input bg-card p-2 text-sm leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-xs"
            />
          </div>
        );
      })}
    </div>
  );
}
