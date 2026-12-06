"use client";

import React from "react";
import Link from "next/link";
import { ChevronDown, Layers, Search, X } from "lucide-react";
import { DesignMenu } from "@/components/design-menu";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { ENABLE_DESIGN_SWITCHER } from "@/hooks/use-design";
import { NAV_BACK } from "@/lib/navigation/transition-types";
import type { NewsFeedResponseDto, NewsFeedView } from "@/lib/news/schemas";
import { ENABLE_NEWS_SEARCH } from "@/lib/search/feature-flag";
import { cn } from "@/lib/utils";
import { NewsLogo } from "./NewsLogo";
import { EXTRA_VIEW_LABELS, TAB_VIEWS } from "./news-feed-constants";

interface NewsFeedHeaderProps {
  isInert: boolean;
  view: NewsFeedView;
  counts: NewsFeedResponseDto["counts"];
  fallbackCount: number;
  filteredCount: number;
  hasActiveFilter: boolean;
  q: string;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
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
  onSelectView,
  onSearchChange,
}: NewsFeedHeaderProps) {
  const activeTab = TAB_VIEWS.find((tab) => tab.id === view);
  const viewLabel = activeTab?.label ?? EXTRA_VIEW_LABELS[view] ?? view;
  const totalCount = activeTab ? counts[activeTab.countKey] : fallbackCount;
  const countLabel = hasActiveFilter ? `${filteredCount}/${totalCount}` : String(totalCount);
  const ActiveIcon = activeTab?.icon ?? Layers;
  const pillToneClass =
    activeTab?.activeSegmentClass ?? "bg-card text-foreground ring-1 ring-border/80 hover:bg-muted/60";

  return (
    <header
      inert={isInert || undefined}
      aria-hidden={isInert || undefined}
      className="shrink-0 border-b border-border/80 bg-background"
    >
      <h1 className="sr-only">News</h1>
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-2.5 px-4 sm:h-15 sm:px-6 xl:max-w-none xl:px-5">
        <Link
          href="/"
          prefetch={true}
          transitionTypes={NAV_BACK}
          aria-label="Về Crisne"
          title="Về trang chủ Crisne"
          className="inline-flex shrink-0 touch-manipulation items-center rounded-lg py-0.5 transition-opacity duration-150 hover:opacity-85 active:scale-95"
        >
          <NewsLogo />
        </Link>

        {ENABLE_NEWS_SEARCH && (
          <label className="relative flex h-8 min-w-0 flex-1 items-center rounded-full border border-border/80 bg-secondary/60 px-3 transition-[border-color,background-color,box-shadow] duration-150 focus-within:bg-card focus-within:ring-2 focus-within:ring-ring sm:h-9 sm:max-w-xs">
            <Search
              className="pointer-events-none mr-1.5 size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={q}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Tìm trong News... (/)"
              aria-label="Tìm kiếm bài tin"
              className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none sm:text-sm"
            />
            {q && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => onSearchChange("")}
                aria-label="Xoá từ khoá"
                className="ml-1 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </label>
        )}

        <div
          className={cn(
            "ml-auto shrink-0 items-center gap-2",
            ENABLE_DESIGN_SWITCHER ? "flex" : "hidden lg:flex"
          )}
        >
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
                  <ActiveIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{viewLabel}</span>
                  <span className="tabular-nums opacity-85">{countLabel}</span>
                  <ChevronDown className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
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
          {ENABLE_DESIGN_SWITCHER && <DesignMenu triggerClassName="size-8 sm:size-9" />}
        </div>
      </div>
    </header>
  );
}
