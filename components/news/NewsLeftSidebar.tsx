"use client";

import React from "react";
import { Activity, Loader2, Plus, Rss, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsFeedResponseDto, NewsFeedView } from "@/lib/news/schemas";
import { cn } from "@/lib/utils";
import { TAB_VIEWS, type WorkerStatusKey } from "./news-feed-constants";

const RAIL_CAPSULE_CLASS =
  "flex w-full flex-col items-center gap-1 rounded-full border border-border/80 bg-card p-1 shadow-2xs sm:gap-0.5 sm:p-0.5";

const RAIL_SEGMENT_BTN =
  "relative size-9 rounded-full text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:size-8";

const ACTIVE_ACCENT_SEGMENT =
  "bg-[var(--editorial-accent)]/12 text-[var(--editorial-accent)] ring-1 ring-[var(--editorial-accent)]/30 hover:bg-[var(--editorial-accent)]/15 hover:text-[var(--editorial-accent)]";

const WORKER_SEGMENT_TONE: Record<WorkerStatusKey, string> = {
  ok: "bg-[var(--status-known-bg)]/70 text-[var(--status-known)] hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)]",
  offline: "bg-destructive/10 text-destructive ring-1 ring-destructive/25 hover:bg-destructive/15 hover:text-destructive",
  unconfigured: "",
  unknown: "",
};

const WORKER_ICON_TONE: Record<WorkerStatusKey, string> = {
  ok: "text-[var(--status-known)]",
  offline: "text-destructive",
  unconfigured: "text-muted-foreground",
  unknown: "text-muted-foreground",
};

interface NewsLeftSidebarProps {
  isInert: boolean;
  view: NewsFeedView;
  counts: NewsFeedResponseDto["counts"];
  sourcesCount: number;
  workerStatus: {
    key: WorkerStatusKey;
    label: string;
    shortLabel: string;
    dotClass: string;
  };
  isCheckingWorker: boolean;
  isFilterOpen: boolean;
  isSourcesOpen: boolean;
  activeFilterCount: number;
  onSelectView: (view: NewsFeedView) => void;
  onOpenPaste: () => void;
  onToggleFilterOpen: () => void;
  onOpenSources: () => void;
  onCheckWorkerHealth: () => void;
}

export function NewsLeftSidebar({
  isInert,
  view,
  counts,
  sourcesCount,
  workerStatus,
  isCheckingWorker,
  isFilterOpen,
  isSourcesOpen,
  activeFilterCount,
  onSelectView,
  onOpenPaste,
  onToggleFilterOpen,
  onOpenSources,
  onCheckWorkerHealth,
}: NewsLeftSidebarProps) {
  return (
    <aside
      aria-label="Công cụ và trạng thái"
      inert={isInert || undefined}
      aria-hidden={isInert || undefined}
      className="flex w-15 shrink-0 flex-col items-center justify-between gap-2.5 overflow-y-auto no-scrollbar border-r border-border/80 bg-background px-1.5 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:w-13 sm:gap-2 sm:px-1.5 sm:pt-2.5 sm:pb-2.5"
    >
      <div className={RAIL_CAPSULE_CLASS}>
        <Button
          type="button"
          size="icon-sm"
          onClick={onOpenPaste}
          aria-label="Thêm link"
          title="Thêm link"
          className="relative size-9 rounded-full shadow-2xs cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:size-8"
        >
          <Plus className="size-4" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onToggleFilterOpen}
          aria-expanded={isFilterOpen}
          aria-label="Lọc"
          title="Lọc theo nguồn, loại, tag, thứ tự"
          className={cn(
            RAIL_SEGMENT_BTN,
            (isFilterOpen || activeFilterCount > 0) && ACTIVE_ACCENT_SEGMENT
          )}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          {activeFilterCount > 0 && (
            <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-[var(--editorial-accent)]" />
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          onClick={onOpenSources}
          aria-label={`RSS & Cron (${sourcesCount})`}
          title={`Nguồn RSS & Cron (${sourcesCount} đã cấu hình)`}
          className={cn(
            "relative flex h-auto min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-xs text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:min-h-9 sm:py-1",
            isSourcesOpen && ACTIVE_ACCENT_SEGMENT
          )}
        >
          <Rss className="size-4 shrink-0" aria-hidden="true" />
          <span className="text-xs leading-none tabular-nums">{sourcesCount}</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onCheckWorkerHealth}
          aria-label={`Worker ${workerStatus.shortLabel}`}
          title={`${workerStatus.label} · Bấm để kiểm tra lại`}
          className={cn(RAIL_SEGMENT_BTN, WORKER_SEGMENT_TONE[workerStatus.key])}
        >
          {isCheckingWorker ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : (
            <Activity className={cn("size-4", WORKER_ICON_TONE[workerStatus.key])} aria-hidden="true" />
          )}
          <span
            aria-hidden="true"
            className={cn("absolute right-1.5 top-1.5 size-1.5 rounded-full", workerStatus.dotClass)}
          />
        </Button>
      </div>

      <nav aria-label="Chế độ xem" className={RAIL_CAPSULE_CLASS}>
        {TAB_VIEWS.map((tab) => {
          const isActive = view === tab.id;
          const Icon = tab.icon;
          const count = counts[tab.countKey];
          return (
            <Button
              key={tab.id}
              type="button"
              variant="ghost"
              onClick={() => onSelectView(tab.id)}
              aria-label={`${tab.label} ${count}`}
              title={`${tab.label} (${count})`}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex h-auto min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-full px-1 py-2 text-xs transition-colors duration-150 cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] sm:min-h-10 sm:py-1.5",
                isActive
                  ? tab.activeSegmentClass
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="text-xs leading-none tabular-nums">{count}</span>
            </Button>
          );
        })}
      </nav>
    </aside>
  );
}
