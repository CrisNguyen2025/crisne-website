"use client";

import React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsFeedResponseDto, NewsFeedView } from "@/lib/news/schemas";
import { cn } from "@/lib/utils";
import { TAB_VIEWS } from "./news-feed-constants";

const LEFT_DOCK_IDS: readonly NewsFeedView[] = ["savedArchived", "dismissed"];
const RIGHT_DOCK_IDS: readonly NewsFeedView[] = ["saved", "inbox"];

const DOCK_TAB_TONE: Partial<
  Record<
    NewsFeedView,
    {
      activeBarClass: string;
      activeBadgeClass: string;
      inactiveBadgeClass?: string;
    }
  >
> = {
  inbox: {
    activeBarClass: "bg-[var(--status-target)]",
    activeBadgeClass:
      "border-[var(--status-target-border)] bg-[var(--status-target-bg)] text-[var(--status-target)]",
    inactiveBadgeClass:
      "border-[var(--status-target-border)] bg-[var(--status-target-bg)] text-[var(--status-target)]",
  },
  saved: {
    activeBarClass: "bg-[var(--status-known)]",
    activeBadgeClass:
      "border-[var(--status-known-border)] bg-[var(--status-known-bg)] text-[var(--status-known)]",
  },
  savedArchived: {
    activeBarClass: "bg-[var(--editorial-accent)]",
    activeBadgeClass:
      "border-[var(--editorial-accent)]/30 bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)]",
  },
  dismissed: {
    activeBarClass: "bg-destructive",
    activeBadgeClass: "border-destructive/25 bg-destructive/12 text-destructive",
  },
};

const DEFAULT_INACTIVE_BADGE_CLASS =
  "border-border/80 bg-secondary text-muted-foreground";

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
    const showBadge = totalCount > 0 || (isActive && hasActiveFilter);
    const tone = DOCK_TAB_TONE[tab.id];
    const badgeToneClass = isActive
      ? (tone?.activeBadgeClass ?? DEFAULT_INACTIVE_BADGE_CLASS)
      : (tone?.inactiveBadgeClass ?? DEFAULT_INACTIVE_BADGE_CLASS);

    return (
      <div key={tab.id} className="relative flex h-full min-w-0">
        {isActive && (
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 z-10 mx-auto h-0.5 w-9 rounded-b-full",
              tone?.activeBarClass ?? "bg-primary"
            )}
          />
        )}
        <Button
          type="button"
          variant="link"
          onClick={() => onSelectView(tab.id)}
          aria-current={isActive ? "page" : undefined}
          aria-label={`${tab.label} (${countLabel})`}
          title={`${tab.label} (${countLabel})`}
          className={cn(
            "h-full w-full min-w-0 flex-col justify-end gap-1 rounded-none px-0.5 pb-2 pt-2.5 no-underline hover:no-underline cursor-pointer touch-manipulation pointer-coarse:after:inset-0",
            isActive
              ? cn(tab.iconClass, "font-semibold")
              : "font-medium text-muted-foreground hover:text-foreground"
          )}
        >
          <span className="relative flex size-6 items-center justify-center">
            <Icon
              className="size-5.5 shrink-0"
              strokeWidth={isActive ? 2.15 : 1.85}
              aria-hidden="true"
            />
            {showBadge && (
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute -top-1.5 left-3.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full border px-1 text-2xs font-semibold leading-none tabular-nums ring-2 ring-card",
                  badgeToneClass
                )}
              >
                {countLabel}
              </span>
            )}
          </span>
          <span className="max-w-full truncate text-xs leading-4">
            {tab.label}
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
          viewBox="0 0 128 24"
          aria-hidden="true"
          className="news-bottom-dock-arch pointer-events-none absolute left-1/2 -translate-x-1/2"
        >
          <path
            d="M0 24 L0 22.5 C26 22.5 36 1.5 64 1.5 C92 1.5 102 22.5 128 22.5 L128 24 Z"
            fill="var(--card)"
          />
          <path
            d="M0 22.5 C26 22.5 36 1.5 64 1.5 C92 1.5 102 22.5 128 22.5"
            fill="none"
            stroke="var(--border)"
            strokeOpacity="0.8"
            strokeWidth="1"
          />
        </svg>

        <div className="mx-auto grid h-16 w-full max-w-lg grid-cols-5 items-stretch">
          {LEFT_TABS.map(renderStatusButton)}

          <div className="relative flex h-full min-w-0 justify-center">
            <Button
              type="button"
              variant="link"
              onClick={onOpenPaste}
              aria-label="Thêm link"
              title="Thêm link"
              className="h-full w-full min-w-0 flex-col justify-end gap-1.5 rounded-none px-0.5 pb-2 pt-0 font-medium text-muted-foreground no-underline hover:text-foreground hover:no-underline cursor-pointer touch-manipulation pointer-coarse:after:-top-4 pointer-coarse:after:inset-x-0 pointer-coarse:after:bottom-0"
            >
              <span className="flex size-12.5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-transform duration-150 ease-out group-hover/button:opacity-92 group-active/button:scale-95 motion-reduce:transition-none">
                <Plus className="size-6" strokeWidth={2.4} aria-hidden="true" />
              </span>
              <span className="max-w-full truncate text-xs leading-4">
                Thêm link
              </span>
            </Button>
          </div>

          {RIGHT_TABS.map(renderStatusButton)}
        </div>
      </div>
    </nav>
  );
}
