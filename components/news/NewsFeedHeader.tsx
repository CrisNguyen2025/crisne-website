"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ChevronDown,
  Layers,
  Loader2,
  Rss,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { DesignMenu } from "@/components/design-menu";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { ENABLE_DESIGN_SWITCHER } from "@/hooks/use-design";
import { NAV_BACK } from "@/lib/navigation/transition-types";
import type { NewsFeedResponseDto, NewsFeedView } from "@/lib/news/schemas";
import { ENABLE_NEWS_SEARCH } from "@/lib/search/feature-flag";
import { cn } from "@/lib/utils";
import { NewsLogo } from "./NewsLogo";
import {
  EXTRA_VIEW_LABELS,
  TAB_VIEWS,
  WORKER_STATUS_META,
  type WorkerStatusKey,
} from "./news-feed-constants";

const WORKER_ICON_TONE: Record<WorkerStatusKey, string> = {
  ok: "text-[var(--status-known)]",
  offline: "text-destructive",
  unconfigured: "text-muted-foreground",
  unknown: "text-muted-foreground",
};

const WORKER_IDLE_SURFACE: Record<WorkerStatusKey, string> = {
  ok: "hover:bg-muted/70",
  offline:
    "bg-destructive/10 text-destructive ring-1 ring-destructive/25 hover:bg-destructive/15",
  unconfigured: "hover:bg-muted/70",
  unknown: "hover:bg-muted/70",
};

interface NewsWorkerJobStatusProps {
  view: NewsFeedView;
  workerStatus: {
    key: WorkerStatusKey;
    label: string;
    shortLabel: string;
    dotClass: string;
  };
  isCheckingWorker: boolean;
  activeJobsCount: number;
  onCheckWorkerHealth?: () => void;
  onSelectView: (view: NewsFeedView) => void;
}

function NewsWorkerJobStatus({
  view,
  workerStatus,
  isCheckingWorker,
  activeJobsCount,
  onCheckWorkerHealth,
  onSelectView,
}: NewsWorkerJobStatusProps) {
  if (activeJobsCount > 0) {
    const isOffline = workerStatus.key === "offline";
    const isQueueView = view === "queue";
    const statusText = isOffline ? "chờ worker" : "đang tóm tắt";
    const actionHint = isQueueView
      ? "Bấm để kiểm tra lại worker"
      : "Bấm để xem hàng đợi";
    const toneClass = isOffline
      ? "bg-destructive/10 text-destructive ring-1 ring-destructive/25 hover:bg-destructive/15 hover:text-destructive"
      : "bg-[var(--status-learning-bg)] text-[var(--status-learning)] ring-1 ring-[var(--status-learning-border)] hover:bg-[var(--status-learning-bg)]/80 hover:text-[var(--status-learning)]";
    const handleJobClick = () => {
      if (isQueueView) {
        onCheckWorkerHealth?.();
        return;
      }
      onSelectView("queue");
    };

    return (
      <Button
        type="button"
        variant="ghost"
        onClick={handleJobClick}
        aria-pressed={isQueueView || undefined}
        aria-label={`${activeJobsCount} link ${statusText} · Xem hàng đợi`}
        title={`${activeJobsCount} link ${statusText} (${workerStatus.label}) · ${actionHint}`}
        className={cn(
          "relative h-9 gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer",
          toneClass
        )}
      >
        {isOffline ? (
          <Activity className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Loader2
            className="size-3.5 shrink-0 animate-spin"
            aria-hidden="true"
          />
        )}
        <span className="tabular-nums font-semibold leading-none">
          {activeJobsCount}
        </span>
        <span className="hidden leading-none sm:inline">{statusText}</span>
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      onClick={onCheckWorkerHealth}
      aria-label={`Worker ${workerStatus.shortLabel}`}
      title={`${workerStatus.label} · Bấm để kiểm tra lại`}
      className={cn(
        "relative size-9 rounded-full text-muted-foreground transition-colors duration-150 cursor-pointer",
        workerStatus.key !== "offline" && "hidden lg:inline-flex",
        WORKER_IDLE_SURFACE[workerStatus.key]
      )}
    >
      {isCheckingWorker ? (
        <Loader2
          className="size-4 animate-spin text-muted-foreground"
          aria-hidden="true"
        />
      ) : (
        <Activity
          className={cn("size-4", WORKER_ICON_TONE[workerStatus.key])}
          aria-hidden="true"
        />
      )}
      <span
        aria-hidden="true"
        className={cn(
          "absolute right-1.5 top-1.5 size-1.5 rounded-full",
          workerStatus.dotClass
        )}
      />
    </Button>
  );
}

interface NewsHeaderSearchProps {
  q: string;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  onChange: (next: string) => void;
}

function NewsHeaderSearch({
  q,
  searchInputRef,
  onChange,
}: NewsHeaderSearchProps) {
  const inputId = useId();
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = searchInputRef ?? fallbackInputRef;
  const [isOpen, setIsOpen] = useState(() => q.length > 0);
  const isExpanded = isOpen || q.length > 0;

  const closeAndBlur = () => {
    setIsOpen(false);
    inputRef.current?.blur();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (containerRef.current?.contains(e.target as Node | null)) return;
      setIsOpen(false);
      inputRef.current?.blur();
    };
    window.addEventListener("pointerdown", handleOutsidePointerDown, {
      passive: true,
    });
    return () =>
      window.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [inputRef, isOpen]);

  const handleLabelClick = () => {
    setIsOpen(true);
    if (document.activeElement !== inputRef.current) {
      inputRef.current?.focus();
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
      return;
    }
    setIsOpen(false);
    if (document.activeElement === inputRef.current) {
      inputRef.current?.blur();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      closeAndBlur();
      return;
    }
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (q) {
      onChange("");
    }
    closeAndBlur();
  };

  const handleClearOrClose = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (q) {
      onChange("");
    }
    closeAndBlur();
    e.currentTarget.blur();
  };

  return (
    <div className="flex min-w-0 flex-1 items-center justify-end">
      <div
        ref={containerRef}
        data-expanded={isExpanded ? "true" : "false"}
        onBlur={handleBlur}
        className={cn(
          "relative flex h-9 max-w-full items-center overflow-hidden rounded-full transition-[width,background-color,box-shadow] duration-250 ease-out motion-reduce:transition-none",
          isExpanded
            ? "w-full bg-secondary/60 ring-1 ring-border/80 focus-within:bg-card focus-within:ring-2 focus-within:ring-ring sm:w-80"
            : "w-9 bg-transparent ring-1 ring-transparent hover:bg-muted/70 focus-within:bg-card focus-within:ring-2 focus-within:ring-ring"
        )}
      >
        <label
          htmlFor={inputId}
          onClick={handleLabelClick}
          title={isExpanded ? undefined : "Tìm kiếm bài tin (/)"}
          className={cn(
            "group/search flex h-full min-w-9 flex-1 items-center touch-manipulation",
            isExpanded ? "cursor-text" : "cursor-pointer"
          )}
        >
          <span
            className={cn(
              "pointer-events-none flex size-9 shrink-0 items-center justify-center text-muted-foreground transition-colors duration-150",
              !isExpanded && "group-hover/search:text-foreground"
            )}
          >
            <Search className="size-4" aria-hidden="true" />
          </span>
          <input
            id={inputId}
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            value={q}
            onFocus={() => setIsOpen(true)}
            onKeyDown={handleKeyDown}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Tìm trong News... (/)"
            aria-label="Tìm kiếm bài tin"
            className={cn(
              "w-0 min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground transition-opacity duration-150 focus:outline-none motion-reduce:transition-none sm:text-sm",
              isExpanded ? "opacity-100" : "pointer-events-none opacity-0"
            )}
          />
        </label>
        {isExpanded && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleClearOrClose}
            aria-label={q ? "Xoá từ khoá" : "Đóng tìm kiếm"}
            title={q ? "Xoá từ khoá" : "Đóng tìm kiếm (Esc)"}
            className="mr-1.5 ml-1 shrink-0 rounded-full text-muted-foreground hover:text-foreground cursor-pointer motion-safe:animate-in motion-safe:fade-in duration-150"
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}

interface NewsFeedHeaderProps {
  isInert: boolean;
  view: NewsFeedView;
  counts: NewsFeedResponseDto["counts"];
  fallbackCount: number;
  filteredCount: number;
  hasActiveFilter: boolean;
  q: string;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  workerStatus?: {
    key: WorkerStatusKey;
    label: string;
    shortLabel: string;
    dotClass: string;
  };
  isCheckingWorker?: boolean;
  activeJobsCount?: number;
  activeFilterCount?: number;
  isFilterOpen?: boolean;
  onCheckWorkerHealth?: () => void;
  onToggleFilterOpen?: () => void;
  onOpenSources?: () => void;
  onSelectView: (view: NewsFeedView) => void;
  onSearchChange: (next: string) => void;
}

export function NewsFeedHeader({
  isInert,
  view,
  counts,
  fallbackCount,
  filteredCount,
  hasActiveFilter,
  q,
  searchInputRef,
  workerStatus = WORKER_STATUS_META.unknown,
  isCheckingWorker = false,
  activeJobsCount = 0,
  activeFilterCount = 0,
  isFilterOpen = false,
  onCheckWorkerHealth,
  onToggleFilterOpen,
  onOpenSources,
  onSelectView,
  onSearchChange,
}: NewsFeedHeaderProps) {
  const activeTab = TAB_VIEWS.find((tab) => tab.id === view);
  const viewLabel = activeTab?.label ?? EXTRA_VIEW_LABELS[view] ?? view;
  const totalCount = activeTab ? counts[activeTab.countKey] : fallbackCount;
  const countLabel = hasActiveFilter
    ? `${filteredCount}/${totalCount}`
    : String(totalCount);
  const ActiveIcon = activeTab?.icon ?? Layers;
  const pillToneClass =
    activeTab?.activeSegmentClass ??
    "bg-card text-foreground ring-1 ring-border/80 hover:bg-muted/60";

  return (
    <header
      inert={isInert || undefined}
      aria-hidden={isInert || undefined}
      className="shrink-0 border-b border-border/80 bg-background"
    >
      <h1 className="sr-only">News</h1>
      <div className="group/header mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-1.5 px-4 sm:h-15 sm:gap-2 sm:px-6 xl:max-w-none xl:px-5">
        <Link
          href="/"
          prefetch={true}
          transitionTypes={NAV_BACK}
          aria-label="Về CGent"
          title="Về trang chủ CGent"
          className="inline-flex shrink-0 touch-manipulation items-center rounded-lg py-0.5 transition-opacity duration-150 hover:opacity-85 active:scale-95"
        >
          <NewsLogo />
        </Link>

        {ENABLE_NEWS_SEARCH && (
          <NewsHeaderSearch
            q={q}
            searchInputRef={searchInputRef}
            onChange={onSearchChange}
          />
        )}

        <div
          className={cn(
            "flex shrink-0 items-center gap-1.5 sm:gap-2",
            !ENABLE_NEWS_SEARCH && "ml-auto"
          )}
        >
          <NewsWorkerJobStatus
            view={view}
            workerStatus={workerStatus}
            isCheckingWorker={isCheckingWorker}
            activeJobsCount={activeJobsCount}
            onCheckWorkerHealth={onCheckWorkerHealth}
            onSelectView={onSelectView}
          />
          {onOpenSources && (
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              onClick={onOpenSources}
              aria-label="Nguồn RSS & Cron"
              title="Nguồn RSS & Cron"
              className="size-9 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer lg:hidden max-sm:group-has-[[data-expanded=true]]/header:hidden"
            >
              <Rss className="size-4" aria-hidden="true" />
            </Button>
          )}
          {onToggleFilterOpen && (
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              onClick={onToggleFilterOpen}
              aria-pressed={isFilterOpen}
              aria-label={
                activeFilterCount > 0 ? `Bộ lọc (${activeFilterCount})` : "Bộ lọc"
              }
              title={
                activeFilterCount > 0 ? `Bộ lọc (${activeFilterCount})` : "Bộ lọc"
              }
              className={cn(
                "relative size-9 rounded-full cursor-pointer lg:hidden",
                isFilterOpen || activeFilterCount > 0
                  ? "bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)] hover:bg-[var(--editorial-accent-soft)]/80"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              {activeFilterCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-[var(--editorial-accent)]"
                />
              )}
            </Button>
          )}
          <div className="hidden lg:block">
            <ActionMenu
              label={`Đang xem: ${viewLabel} (${countLabel})`}
              align="end"
              triggerClassName={cn(
                "h-9 w-auto gap-1.5 rounded-full px-3 text-xs shadow-2xs",
                pillToneClass
              )}
              icon={
                <span className="inline-flex items-center gap-1.5">
                  <ActiveIcon
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{viewLabel}</span>
                  <span className="tabular-nums opacity-85">{countLabel}</span>
                  <ChevronDown
                    className="size-3.5 shrink-0 opacity-75"
                    aria-hidden="true"
                  />
                </span>
              }
              items={TAB_VIEWS.map((tab) => ({
                label: tab.label,
                icon: tab.icon,
                iconClassName: tab.iconClass,
                badge: (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {counts[tab.countKey]}
                  </span>
                ),
                active: view === tab.id,
                onSelect: () => onSelectView(tab.id),
              }))}
            />
          </div>
          {ENABLE_DESIGN_SWITCHER && (
            <DesignMenu triggerClassName="size-8 sm:size-9" />
          )}
        </div>
      </div>
    </header>
  );
}
