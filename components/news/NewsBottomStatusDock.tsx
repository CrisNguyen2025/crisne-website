"use client";

import React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsFeedResponseDto, NewsFeedView } from "@/lib/news/schemas";
import { cn } from "@/lib/utils";
import { TAB_VIEWS } from "./news-feed-constants";

const LEFT_DOCK_IDS: readonly NewsFeedView[] = ["savedArchived", "dismissed"];
const RIGHT_DOCK_IDS: readonly NewsFeedView[] = ["saved", "inbox"];

function pickDockTabs(ids: readonly NewsFeedView[]) {
  return ids
    .map((id) => TAB_VIEWS.find((tab) => tab.id === id))
    .filter((tab): tab is (typeof TAB_VIEWS)[number] => Boolean(tab));
}

const LEFT_TABS = pickDockTabs(LEFT_DOCK_IDS);
const RIGHT_TABS = pickDockTabs(RIGHT_DOCK_IDS);

interface NewsBottomStatusDockProps {
  isInert: boolean;
  view: NewsFeedView;
  counts: NewsFeedResponseDto["counts"];
  filteredCount: number;
  hasActiveFilter: boolean;
  onSelectView: (view: NewsFeedView) => void;
  onOpenPaste: () => void;
}

export function NewsBottomStatusDock({
  isInert,
  view,
  counts,
  filteredCount,
  hasActiveFilter,
  onSelectView,
  onOpenPaste,
}: NewsBottomStatusDockProps) {
  const renderStatusButton = (tab: (typeof TAB_VIEWS)[number]) => {
    const isActive = view === tab.id;
    const Icon = tab.icon;
    const totalCount = counts[tab.countKey];
    const countLabel =
      isActive && hasActiveFilter ? `${filteredCount}/${totalCount}` : String(totalCount);

    return (
      <div key={tab.id} className="flex h-full min-w-0">
        <Button
          type="button"
          variant="link"
          onClick={() => onSelectView(tab.id)}
          aria-current={isActive ? "page" : undefined}
          aria-label={`${tab.label} (${countLabel})`}
          title={`${tab.label} (${countLabel})`}
          className={cn(
            "h-full w-full min-w-0 justify-center gap-1.5 rounded-none px-1 py-0 no-underline hover:no-underline cursor-pointer touch-manipulation pointer-coarse:after:inset-0",
            isActive
              ? tab.iconClass
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Icon
            className={cn(
              "size-5.5 shrink-0 transition-transform duration-150 ease-out motion-reduce:transition-none",
              isActive ? "scale-105 opacity-100" : "opacity-75"
            )}
            strokeWidth={isActive ? 2.35 : 1.75}
            aria-hidden="true"
          />
          <span
            className={cn(
              "shrink-0 text-xs leading-none tabular-nums",
              isActive ? "font-semibold" : "font-normal"
            )}
          >
            {countLabel}
          </span>
        </Button>
      </div>
    );
  };

  return (
    <nav
      aria-label="Trạng thái tin"
      inert={isInert || undefined}
      aria-hidden={isInert || undefined}
      className="news-bottom-dock-wrap pointer-events-none absolute inset-x-0 bottom-0 z-20 lg:hidden"
    >
      <div className="news-bottom-dock-surface pointer-events-auto relative border-t border-border/80 bg-card">
        <svg
          viewBox="0 0 120 20"
          aria-hidden="true"
          className="news-bottom-dock-arch pointer-events-none absolute left-1/2 -translate-x-1/2"
        >
          <path
            d="M0 20 L0 18.5 C24 18.5 34 1.5 60 1.5 C86 1.5 96 18.5 120 18.5 L120 20 Z"
            fill="var(--card)"
          />
          <path
            d="M0 18.5 C24 18.5 34 1.5 60 1.5 C86 1.5 96 18.5 120 18.5"
            fill="none"
            stroke="var(--border)"
            strokeOpacity="0.8"
            strokeWidth="1"
          />
        </svg>

        <div className="mx-auto grid h-12 w-full max-w-lg grid-cols-5 items-center">
          {LEFT_TABS.map(renderStatusButton)}

          <div className="relative flex h-full min-w-0 items-center justify-center">
            <Button
              type="button"
              variant="link"
              onClick={onOpenPaste}
              aria-label="Thêm link"
              title="Thêm link"
              className="h-full w-full min-w-0 items-center justify-center rounded-none p-0 no-underline hover:no-underline cursor-pointer touch-manipulation pointer-coarse:after:-top-3 pointer-coarse:after:inset-x-0 pointer-coarse:after:bottom-0"
            >
              <span className="flex size-12 -translate-y-3 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-transform duration-150 ease-out group-hover/button:opacity-92 group-active/button:scale-95 motion-reduce:transition-none">
                <Plus className="size-5.5" strokeWidth={2.4} aria-hidden="true" />
              </span>
            </Button>
          </div>

          {RIGHT_TABS.map(renderStatusButton)}
        </div>
      </div>
    </nav>
  );
}
