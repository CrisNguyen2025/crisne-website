"use client";

import React, { useEffect, useRef } from "react";
import { RotateCcw } from "lucide-react";
import { splitEmphasis } from "@/lib/news/emphasis";
import type { LessonStatus } from "@/lib/roadmap/status";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const MAX_STATEMENTS_PER_SOURCE = 10;

export const LESSON_STATUS_DISPLAY: Record<LessonStatus, string> = {
  target: "Mục tiêu",
  learning: "Đang học",
  known: "Đã nắm",
};

export const LESSON_STATUS_ACTIVE_PILL_CLASS: Record<LessonStatus, string> = {
  target:
    "border-[var(--status-target-border)] bg-[var(--status-target-bg)] text-[var(--status-target)] font-medium hover:bg-[var(--status-target-bg)] hover:text-[var(--status-target)]",
  learning:
    "border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] text-[var(--status-learning)] font-medium hover:bg-[var(--status-learning-bg)] hover:text-[var(--status-learning)]",
  known:
    "border-[var(--status-known-border)] bg-[var(--status-known-bg)] text-[var(--status-known)] font-medium hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)]",
};

export interface StatementDraft {
  /** The takeaway as the AI wrote it, without `**` markers: kept as the provenance excerpt */
  original: string;
  text: string;
  isSelected: boolean;
}

export function plainTakeaway(text: string): string {
  return splitEmphasis(text)
    .map((segment) => segment.text)
    .join("")
    .trim();
}

export function toStatementDrafts(
  takeaways: string[],
  fallbackTldr?: string | null
): StatementDraft[] {
  const fromTakeaways = takeaways
    .map(plainTakeaway)
    .filter(Boolean)
    .slice(0, MAX_STATEMENTS_PER_SOURCE);
  if (fromTakeaways.length > 0) {
    return fromTakeaways.map((text) => ({ original: text, text, isSelected: true }));
  }
  const cleanTldr = fallbackTldr ? plainTakeaway(fallbackTldr) : "";
  return cleanTldr ? [{ original: cleanTldr, text: cleanTldr, isSelected: true }] : [];
}

function syncTextareaHeight(el: HTMLTextAreaElement | null) {
  if (!el) return;
  if (typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content")) {
    el.style.height = "";
    return;
  }
  el.style.height = "auto";
  if (el.scrollHeight > 0) {
    el.style.height = `${el.scrollHeight}px`;
  }
}

export function StatementDraftCard({
  draft,
  index,
  onUpdate,
}: {
  draft: StatementDraft;
  index: number;
  onUpdate: (index: number, patch: Partial<StatementDraft>) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isEdited = draft.text.trim() !== draft.original;
  const isEmpty = draft.isSelected && !draft.text.trim();

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content")) return;
    syncTextareaHeight(el);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncTextareaHeight(el));
    observer.observe(el);
    return () => observer.disconnect();
  }, [draft.text]);

  return (
    <li
      className={cn(
        "rounded-xl border transition-[border-color,background-color,box-shadow,opacity] duration-150",
        draft.isSelected
          ? "border-border bg-background focus-within:border-[var(--ring)] focus-within:ring-2 focus-within:ring-[var(--ring)]/20"
          : "border-border/60 bg-muted/30 opacity-60",
        isEmpty && "border-destructive/60"
      )}
    >
      <div className="flex items-start gap-3 px-3 py-2.5">
        <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
          <input
            type="checkbox"
            checked={draft.isSelected}
            onChange={(e) => onUpdate(index, { isSelected: e.target.checked })}
            aria-label={`Chọn ý ${index + 1}`}
            className="size-4 rounded border-input accent-[var(--editorial-accent)] cursor-pointer"
          />
          <span aria-hidden="true" className="text-xs font-medium tabular-nums text-muted-foreground">
            {index + 1}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <textarea
            ref={textareaRef}
            value={draft.text}
            onChange={(e) => {
              syncTextareaHeight(e.currentTarget);
              onUpdate(index, { text: e.target.value });
            }}
            aria-label={`Nội dung ý ${index + 1}`}
            rows={2}
            className="block field-sizing-content min-h-11 w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none sm:text-sm"
          />

          {(isEdited || isEmpty) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
              {isEmpty ? (
                <span className="font-medium text-destructive">Ý đang trống sẽ không được lưu</span>
              ) : (
                <span className="rounded-md bg-[var(--editorial-accent-soft)] px-1.5 py-0.5 font-medium text-[var(--editorial-accent)]">
                  Đã chỉnh sửa
                </span>
              )}
              {isEdited && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => onUpdate(index, { text: draft.original })}
                  className="h-6 gap-1 px-1.5 text-xs font-normal text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  <span>Khôi phục</span>
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
