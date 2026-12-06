"use client";

import React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsFeedResponseDto, NewsFeedView } from "@/lib/news/schemas";
import { cn } from "@/lib/utils";
import { TAB_VIEWS } from "./news-feed-constants";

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
  const midpoint = Math.ceil(TAB_VIEWS.length / 2);
  const leftTabs = TAB_VIEWS.slice(0, midpoint);
  const rightTabs = TAB_VIEWS.slice(midpoint);

  const renderStatusButton = (tab: (typeof TAB_VIEWS)[number]) => {
    const isActive = view === tab.id;
    const Icon = tab.icon;
    const totalCount = counts[tab.countKey];
    const countLabel =
      isActive && hasActiveFilter ? `${filteredCount}/${totalCount}` : String(totalCount);

    return (
      <Button
        key={tab.id}
        type="button"
        variant="ghost"
        onClick={() => onSelectView(tab.id)}
        aria-current={isActive ? "page" : undefined}
        aria-label={`${tab.label} (${countLabel})`}
        title={`${tab.label} (${countLabel})`}
        className={cn(
          "relative h-9 min-w-13 justify-center gap-1.5 rounded-full px-2.5 text-xs transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none cursor-pointer pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-['']",
          isActive
            ? tab.activeSegmentClass
            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className="shrink-0 tabular-nums leading-none">{countLabel}</span>
      </Button>
    );
  };

  return (
    <nav
      aria-label="Trạng thái tin"
      inert={isInert || undefined}
      aria-hidden={isInert || undefined}
      className="news-bottom-dock-wrap pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center bg-gradient-to-t from-background/95 via-background/60 to-transparent pt-3 lg:hidden"
    >
      <div className="pointer-events-auto inline-flex max-w-full items-center gap-1 rounded-full border border-border/80 bg-card/95 p-1 shadow-lg backdrop-blur-md">
        {leftTabs.map(renderStatusButton)}
        <Button
          type="button"
          size="icon-lg"
          onClick={onOpenPaste}
          aria-label="Thêm link"
          title="Thêm link"
          className="mx-0.5 size-9 shrink-0 rounded-full shadow-xs cursor-pointer"
        >
          <Plus className="size-4" strokeWidth={2.25} aria-hidden="true" />
        </Button>
        {rightTabs.map(renderStatusButton)}
      </div>
    </nav>
  );
}
