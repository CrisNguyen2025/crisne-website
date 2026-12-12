"use client";

import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronRight,
  List,
  Newspaper,
  Search,
  X,
} from "lucide-react";
import type { ContentHeading } from "@/lib/roadmap/content-utils";
import { splitSectionLabel } from "@/lib/roadmap/section-label";
import {
  DEFAULT_LESSON_STATUS,
  LESSON_STATUS_LABEL,
  type LessonStatus,
} from "@/lib/roadmap/status";
import type {
  ChecklistItem,
  RoadmapMeta,
  SectionGroup,
} from "@/lib/roadmap/types";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { SwipeBackNavigator } from "@/components/ui/swipe-back-navigator";
import { FloatingMenuBubble } from "@/components/ui/floating-menu-bubble";
import { NAV_BACK, NAV_FORWARD } from "@/lib/navigation/transition-types";
import { DesignMenu } from "@/components/design-menu";
import { CGentLogo } from "@/components/ui/cgent-logo";
import { NEWS_BRAND_ICON_SRC, NEWS_BRAND_ICON_SRCSET } from "@/lib/pwa/brand-assets";
import { useCollapseLeftNav, useIsAbotSidebarOpen } from "@/hooks/use-abot-sidebar";
import { MOBILE_VIEWPORT_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { NEWS_PATH } from "@/lib/news/paths";
import { ENABLE_SEARCH_FEATURES } from "@/lib/search/feature-flag";
import { openGlobalSearch } from "@/lib/search/search-controller";
import { cn, getScrollBehavior } from "@/lib/utils";
import { lessonPath, topicPath } from "@/lib/roadmap/paths";
import { SidebarLessonToc, useActiveHeading } from "./LectureToc";
import { STATUS_ICON, STATUS_ICON_TONE } from "./LessonStatus";

export interface SectionOverride {
  open: boolean;
  whenDefaultWas: string | null;
}

export function isSectionExpanded(
  overrides: Record<string, boolean | SectionOverride>,
  groupKey: string,
  defaultOpenKey: string | null
): boolean {
  if (groupKey in overrides) {
    const entry = overrides[groupKey];
    if (typeof entry === "boolean") {
      return entry;
    }
    if (
      !entry.open &&
      defaultOpenKey !== null &&
      groupKey === defaultOpenKey &&
      entry.whenDefaultWas !== defaultOpenKey
    ) {
      return true;
    }
    return entry.open;
  }
  return defaultOpenKey !== null && groupKey === defaultOpenKey;
}

export function toggleSectionOverride(
  overrides: Record<string, boolean | SectionOverride>,
  groupKey: string,
  defaultOpenKey: string | null
): Record<string, SectionOverride> {
  const currentlyOpen = isSectionExpanded(overrides, groupKey, defaultOpenKey);
  const normalized: Record<string, SectionOverride> = {};
  for (const [k, v] of Object.entries(overrides)) {
    normalized[k] =
      typeof v === "boolean" ? { open: v, whenDefaultWas: defaultOpenKey } : v;
  }
  normalized[groupKey] = {
    open: !currentlyOpen,
    whenDefaultWas: defaultOpenKey,
  };
  return normalized;
}

export function preserveOpenSectionOverride(
  overrides: Record<string, SectionOverride>,
  defaultOpenKey: string | null
): Record<string, SectionOverride> {
  if (defaultOpenKey === null || defaultOpenKey in overrides) {
    return overrides;
  }
  return {
    ...overrides,
    [defaultOpenKey]: { open: true, whenDefaultWas: defaultOpenKey },
  };
}

const EMPTY_SECTION_OVERRIDES: Record<string, SectionOverride> = {};
const sectionOverridesCache = new Map<
  string,
  Record<string, SectionOverride>
>();
const sectionOverrideListeners = new Set<() => void>();

function subscribeSectionOverrides(listener: () => void) {
  sectionOverrideListeners.add(listener);
  return () => {
    sectionOverrideListeners.delete(listener);
  };
}

function getSectionOverridesSnapshot(
  storageKey: string
): Record<string, SectionOverride> {
  if (typeof window === "undefined") return EMPTY_SECTION_OVERRIDES;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) {
      sectionOverridesCache.delete(storageKey);
      return EMPTY_SECTION_OVERRIDES;
    }
    const cached = sectionOverridesCache.get(storageKey);
    if (cached && JSON.stringify(cached) === raw) {
      return cached;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return EMPTY_SECTION_OVERRIDES;
    const next = parsed as Record<string, SectionOverride>;
    sectionOverridesCache.set(storageKey, next);
    return next;
  } catch {
    return EMPTY_SECTION_OVERRIDES;
  }
}

function setPersistedSectionOverrides(
  storageKey: string,
  next: Record<string, SectionOverride>
) {
  sectionOverridesCache.set(storageKey, next);
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(next));
  } catch {}
  for (const listener of sectionOverrideListeners) {
    listener();
  }
}

export interface LecturePagerLink {
  href: string;
  label: string;
  title: string;
  onClick?: () => void;
}

export function LecturePager({
  prev,
  next,
}: {
  prev?: LecturePagerLink;
  next?: LecturePagerLink;
}) {
  if (!prev && !next) return null;

  return (
    <footer className="mt-10 grid grid-cols-2 gap-2.5 border-t border-border pt-5 sm:mt-12 sm:gap-4 sm:pt-6">
      {prev ? (
        <Link
          href={prev.href}
          prefetch={true}
          transitionTypes={NAV_BACK}
          onClick={prev.onClick}
          className="group flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-card/60 px-3 py-2.5 text-left transition-colors hover:border-foreground/20 sm:gap-1 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-1"
        >
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{prev.label}</span>
          </span>
          <span className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-[var(--editorial-accent)]">
            {prev.title}
          </span>
        </Link>
      ) : (
        <div />
      )}

      {next ? (
        <Link
          href={next.href}
          prefetch={true}
          transitionTypes={NAV_FORWARD}
          onClick={next.onClick}
          className="group flex min-w-0 flex-col items-end gap-0.5 rounded-xl border border-border bg-card/60 px-3 py-2.5 text-right transition-colors hover:border-foreground/20 sm:gap-1 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-1"
        >
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <span>{next.label}</span>
            <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
          </span>
          <span className="max-w-full truncate text-sm font-medium text-foreground transition-colors group-hover:text-[var(--editorial-accent)]">
            {next.title}
          </span>
        </Link>
      ) : (
        <div />
      )}
    </footer>
  );
}

function scheduleButtonScrollIntoView(
  scrollEl: HTMLElement | null,
  buttonEl: HTMLElement
) {
  window.setTimeout(() => {
    const behavior = getScrollBehavior();
    if (!scrollEl || !scrollEl.contains(buttonEl)) {
      buttonEl.scrollIntoView({ block: "nearest", behavior });
      return;
    }
    const containerRect = scrollEl.getBoundingClientRect();
    const btnRect = buttonEl.getBoundingClientRect();
    if (
      btnRect.top < containerRect.top + 8 ||
      btnRect.bottom > containerRect.bottom - 8
    ) {
      buttonEl.scrollIntoView({ block: "nearest", behavior });
    }
  }, 210);
}

interface MobileSheetHeaderProps {
  topicSlug: string;
  topicTitle: string;
  activeTab: "outline" | "lessons";
  hasOutlineTab: boolean;
  onSelectTab: (tab: "outline" | "lessons") => void;
  onClose: () => void;
}

function MobileSheetHeader({
  topicSlug,
  topicTitle,
  activeTab,
  hasOutlineTab,
  onSelectTab,
  onClose,
}: MobileSheetHeaderProps) {
  return (
    <div className="shrink-0 border-b border-border px-4 pb-2.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        {activeTab === "outline" ? (
          <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight text-foreground">
            Trong bài này
          </span>
        ) : (
          <Link
            href={topicPath(topicSlug)}
            prefetch={true}
            transitionTypes={NAV_BACK}
            onClick={onClose}
            className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight text-foreground transition-colors hover:text-[var(--editorial-accent)]"
          >
            {topicTitle}
          </Link>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Đóng danh sách bài học"
          className="size-8 text-muted-foreground hover:bg-[var(--editorial-sidebar-hover)] hover:text-foreground cursor-pointer"
        >
          <X className="size-4" />
        </Button>
      </div>
      {hasOutlineTab && (
        <div
          role="tablist"
          aria-label="Chế độ mục lục"
          className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-secondary/80 p-0.5"
        >
          <Button
            type="button"
            role="tab"
            variant="ghost"
            size="xs"
            aria-selected={activeTab === "outline"}
            onClick={() => onSelectTab("outline")}
            className={cn(
              "h-7 rounded-md text-xs font-medium cursor-pointer",
              activeTab === "outline"
                ? "bg-card text-foreground shadow-2xs hover:bg-card"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Trong bài này
          </Button>
          <Button
            type="button"
            role="tab"
            variant="ghost"
            size="xs"
            aria-selected={activeTab === "lessons"}
            onClick={() => onSelectTab("lessons")}
            className={cn(
              "h-7 rounded-md text-xs font-medium cursor-pointer",
              activeTab === "lessons"
                ? "bg-card text-foreground shadow-2xs hover:bg-card"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Danh sách bài
          </Button>
        </div>
      )}
    </div>
  );
}

interface LectureSyllabusNavProps {
  topicSlug: string;
  siblingGroups: SectionGroup[];
  activeView: "summary" | "lesson";
  activeLessonId?: string;
  defaultOpenSectionKey: string | null;
  sectionOverrides: Record<string, SectionOverride>;
  canWrite: boolean;
  ownerStatusById: Record<string, LessonStatus>;
  headings: ContentHeading[];
  activeHeadingId: string;
  onJumpHeading: (e: React.MouseEvent<HTMLAnchorElement>, id: string) => void;
  onToggleSection: (groupKey: string, buttonEl: HTMLElement) => void;
  onSelectLesson: (lessonId: string, sectionKey: string) => void;
  onAfterNavigate?: () => void;
  density?: "default" | "comfortable";
  showInlineToc?: boolean;
}

function LectureSyllabusNav({
  topicSlug,
  siblingGroups,
  activeView,
  activeLessonId,
  defaultOpenSectionKey,
  sectionOverrides,
  canWrite,
  ownerStatusById,
  headings,
  activeHeadingId,
  onJumpHeading,
  onToggleSection,
  onSelectLesson,
  onAfterNavigate,
  density = "default",
  showInlineToc = true,
}: LectureSyllabusNavProps) {
  const isSingleUnscopedGroup =
    siblingGroups.length === 1 && siblingGroups[0].section === null;
  const totalLessonsCount = siblingGroups.reduce(
    (acc, g) => acc + g.items.length,
    0
  );
  const namedSectionsCount = siblingGroups.filter(
    (g) => g.section !== null
  ).length;

  const renderLessonItems = (items: ChecklistItem[], sectionKey: string) => (
    <ul className="space-y-0.5">
      {items.map((sib) => {
        const isActive = activeView === "lesson" && sib.id === activeLessonId;
        const sibStatus = ownerStatusById[sib.id] ?? DEFAULT_LESSON_STATUS;
        const StatusIcon = STATUS_ICON[sibStatus];
        return (
          <li key={sib.id}>
            <Link
              href={lessonPath(topicSlug, sib.slug || sib.id)}
              prefetch={true}
              transitionTypes={NAV_FORWARD}
              data-lesson-nav-id={sib.id}
              onClick={() => {
                onSelectLesson(sib.id, sectionKey);
                onAfterNavigate?.();
              }}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-lg px-2 text-sm font-medium leading-snug transition-colors duration-150 active:bg-[var(--editorial-sidebar-active)]",
                density === "comfortable"
                  ? "min-h-10 py-2"
                  : "min-h-8 py-1.5",
                isActive
                  ? "text-[var(--editorial-accent)]"
                  : "text-muted-foreground hover:bg-[var(--editorial-sidebar-hover)] hover:text-foreground"
              )}
            >
              {canWrite && (
                <StatusIcon
                  role="img"
                  aria-label={LESSON_STATUS_LABEL[sibStatus]}
                  className={cn(
                    "size-3 shrink-0 sm:size-3.5",
                    STATUS_ICON_TONE[sibStatus]
                  )}
                />
              )}
              <span className="line-clamp-2 min-w-0 flex-1">{sib.title}</span>
            </Link>
            {isActive && showInlineToc && (
              <SidebarLessonToc
                headings={headings}
                activeHeadingId={activeHeadingId}
                onJump={onJumpHeading}
                onAfterJump={onAfterNavigate}
                density={density}
              />
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <nav aria-label="Bài học trong topic" className="space-y-2">
      {totalLessonsCount > 0 && (
        <p className="px-2 text-xs tabular-nums text-muted-foreground">
          {totalLessonsCount} bài
          {namedSectionsCount > 0 ? ` · ${namedSectionsCount} mục` : ""}
        </p>
      )}
      {totalLessonsCount === 0 && (
        <div className="px-2 py-8 text-center">
          <BookOpen
            aria-hidden="true"
            className="mx-auto mb-3 size-5 text-muted-foreground/60"
          />
          <p className="text-sm font-medium text-foreground/90">
            Chưa có bài học nào
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Bài học của topic này sẽ hiện ở đây.
          </p>
        </div>
      )}
      {totalLessonsCount > 0 &&
        (isSingleUnscopedGroup ? (
          renderLessonItems(siblingGroups[0].items, "__none__")
        ) : (
          <div className="space-y-3">
            {siblingGroups.map((group) => {
              const groupKey = group.section ?? "__none__";
              const isOpen = isSectionExpanded(
                sectionOverrides,
                groupKey,
                defaultOpenSectionKey
              );
              const isCurrentSection =
                activeView === "lesson" &&
                defaultOpenSectionKey !== null &&
                groupKey === defaultOpenSectionKey;
              const { primary, sub } = splitSectionLabel(group.section);

              return (
                <div key={groupKey}>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-expanded={isOpen}
                    onClick={(e) => onToggleSection(groupKey, e.currentTarget)}
                    className={cn(
                      "h-auto w-full items-start justify-start gap-1.5 rounded-lg px-2 text-left whitespace-normal hover:bg-[var(--editorial-sidebar-hover)] cursor-pointer",
                      density === "comfortable"
                        ? "min-h-10 py-2"
                        : "min-h-8 py-1.5"
                    )}
                  >
                    <ChevronRight
                      className={cn(
                        "mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
                        isOpen && "rotate-90 text-foreground"
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block text-sm font-semibold leading-snug text-foreground">
                        {primary}
                      </span>
                      {sub && (
                        <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                          {sub}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 flex shrink-0 items-center gap-1.5">
                      <span
                        aria-label={
                          !isOpen && isCurrentSection
                            ? "Mục đang đọc"
                            : undefined
                        }
                        aria-hidden={isOpen || !isCurrentSection || undefined}
                        className={cn(
                          "size-1.5 rounded-full transition-opacity duration-150",
                          !isOpen && isCurrentSection
                            ? "bg-[var(--editorial-accent)] opacity-100"
                            : "opacity-0"
                        )}
                      />
                      <span className="text-xs font-normal tabular-nums text-muted-foreground">
                        {group.items.length}
                      </span>
                    </span>
                  </Button>

                  <div
                    inert={!isOpen || undefined}
                    className={cn(
                      "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
                      isOpen
                        ? "grid-rows-[1fr] opacity-100"
                        : "grid-rows-[0fr] opacity-0"
                    )}
                  >
                    <div className="overflow-hidden">
                      <div className="mt-0.5 pl-1 pb-1">
                        {renderLessonItems(group.items, groupKey)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
    </nav>
  );
}

interface LectureDesktopHeaderProps {
  topic: RoadmapMeta;
  activeView: "summary" | "lesson";
  canWrite: boolean;
  isAbotSidebarOpen: boolean;
  collapseLeftNav: boolean;
  sidebarHeaderAction?: React.ReactNode;
  onOpenDrawer: () => void;
}

function LectureDesktopHeader({
  topic,
  activeView,
  canWrite,
  isAbotSidebarOpen,
  collapseLeftNav,
  sidebarHeaderAction,
  onOpenDrawer,
}: LectureDesktopHeaderProps) {
  return (
    <header className="sticky top-0 z-30 hidden h-14 w-full border-b border-border bg-background lg:block lg:[view-transition-name:lecture-top-header]">
      <div
        className={cn(
          "mx-auto flex h-full w-full items-center gap-2.5 px-4 sm:gap-3 sm:px-6",
          !isAbotSidebarOpen && "lg:px-8"
        )}
      >
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={onOpenDrawer}
          aria-label="Mở danh sách bài học"
          className={cn(
            "size-9 shrink-0 cursor-pointer sm:size-7",
            !collapseLeftNav && "lg:hidden"
          )}
        >
          <List className="size-4" />
        </Button>

        <Link
          href="/"
          prefetch={true}
          transitionTypes={NAV_BACK}
          className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold tracking-tight text-foreground transition-colors hover:text-[var(--editorial-accent)]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- static PWA icon */}
          <img
            src={NEWS_BRAND_ICON_SRC}
            srcSet={NEWS_BRAND_ICON_SRCSET}
            alt=""
            aria-hidden="true"
            width={24}
            height={24}
            decoding="async"
            className="size-6 shrink-0 rounded-full object-contain"
          />
          <CGentLogo size="sm" className="hidden sm:inline-flex" />
        </Link>

        <span
          aria-hidden="true"
          className="hidden h-5 w-px shrink-0 bg-border sm:inline"
        />

        <Link
          href={topicPath(topic.slug)}
          prefetch={true}
          transitionTypes={activeView === "lesson" ? NAV_BACK : undefined}
          className="min-w-0 truncate text-sm font-medium text-foreground transition-colors hover:text-[var(--editorial-accent)]"
        >
          {topic.title}
        </Link>

        {canWrite && ENABLE_SEARCH_FEATURES && (
          <Button
            type="button"
            variant="outline"
            onClick={openGlobalSearch}
            aria-label="Tìm kiếm nhanh (Cmd+K)"
            className="ml-auto size-9 shrink-0 cursor-pointer justify-center bg-card px-0 text-sm font-normal text-muted-foreground sm:mx-auto sm:h-9 sm:w-full sm:max-w-sm sm:justify-start sm:px-3"
          >
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden truncate sm:inline">
              Tìm Lesson, News…
            </span>
            <kbd className="ml-auto hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground sm:inline">
              ⌘K
            </kbd>
          </Button>
        )}

        <div
          className={cn(
            "flex shrink-0 items-center gap-1.5",
            !(canWrite && ENABLE_SEARCH_FEATURES) && "ml-auto"
          )}
        >
          <nav
            aria-label="Khu vực"
            className="hidden items-center gap-1 lg:flex"
          >
            <Link
              href="/"
              prefetch={true}
              transitionTypes={NAV_BACK}
              aria-current="page"
              className="inline-flex h-8 items-center rounded-lg px-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
            >
              Topics
            </Link>
            <Link
              href={NEWS_PATH}
              prefetch={true}
              transitionTypes={NAV_FORWARD}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Newspaper className="size-3.5" aria-hidden="true" />
              <span>News</span>
            </Link>
          </nav>
          <DesignMenu />
          {sidebarHeaderAction}
        </div>
      </div>
    </header>
  );
}

interface LectureShellProps {
  topic: RoadmapMeta;
  siblingGroups: SectionGroup[];
  activeView: "summary" | "lesson";
  activeLessonId?: string;
  defaultOpenSectionKey: string | null;
  canWrite: boolean;
  ownerStatusById: Record<string, LessonStatus>;
  headings: ContentHeading[];
  sidebarHeaderAction?: React.ReactNode;
  isTransitioning?: boolean;
  articleDataAttributes?: {
    "data-roadmap-context"?: boolean;
    "data-roadmap-slug"?: string;
    "data-roadmap-title"?: string;
    "data-lesson-slug"?: string;
    "data-lesson-title"?: string;
    "data-section"?: string;
  };
  onLessonNavigate?: (lessonId: string) => void;
  prevLink?: LecturePagerLink;
  nextLink?: LecturePagerLink;
  children: React.ReactNode;
}

export function LectureShell({
  topic,
  siblingGroups,
  activeView,
  activeLessonId,
  defaultOpenSectionKey,
  canWrite,
  ownerStatusById,
  headings,
  sidebarHeaderAction,
  isTransitioning = false,
  articleDataAttributes,
  onLessonNavigate,
  prevLink,
  nextLink,
  children,
}: LectureShellProps) {
  const scrollStorageKey = `roadmap:syllabus-scroll:${topic.slug}`;
  const sectionsStorageKey = `roadmap:syllabus-sections:${topic.slug}`;
  const syllabusScrollRef = useRef<HTMLDivElement>(null);
  const drawerScrollRef = useRef<HTMLDivElement>(null);
  const scrollSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current !== null) {
        window.clearTimeout(scrollSaveTimerRef.current);
      }
    };
  }, []);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [mobileSheetTab, setMobileSheetTab] = useState<"outline" | "lessons">("outline");
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const isAbotSidebarOpen = useIsAbotSidebarOpen();
  const collapseLeftNav = useCollapseLeftNav();
  const hasOutlineTab = isMobile && activeView === "lesson" && headings.length > 0;
  const activeSheetTab = hasOutlineTab ? mobileSheetTab : "lessons";
  const sectionOverrides = useSyncExternalStore(
    subscribeSectionOverrides,
    () => getSectionOverridesSnapshot(sectionsStorageKey),
    () => EMPTY_SECTION_OVERRIDES
  );
  const { activeHeadingId, jumpToHeading } = useActiveHeading(headings);

  useLayoutEffect(() => {
    const scrollEl = syllabusScrollRef.current;
    if (!scrollEl) return;
    try {
      const savedScroll = window.sessionStorage.getItem(scrollStorageKey);
      if (savedScroll !== null) {
        const parsed = Number(savedScroll);
        if (Number.isFinite(parsed) && parsed >= 0) {
          scrollEl.scrollTop = parsed;
        }
      }
    } catch {}

    const targetSelector = activeLessonId
      ? `[data-lesson-nav-id="${activeLessonId}"]`
      : null;
    const activeEl = targetSelector
      ? scrollEl.querySelector<HTMLElement>(targetSelector)
      : null;
    if (activeEl) {
      const containerRect = scrollEl.getBoundingClientRect();
      const itemRect = activeEl.getBoundingClientRect();
      if (
        itemRect.top < containerRect.top + 24 ||
        itemRect.bottom > containerRect.bottom - 24
      ) {
        activeEl.scrollIntoView({ block: "nearest" });
        try {
          window.sessionStorage.setItem(
            scrollStorageKey,
            String(scrollEl.scrollTop)
          );
        } catch {}
      }
    }
  }, [activeView, activeLessonId, scrollStorageKey]);

  const persistSyllabusScroll = () => {
    const scrollEl = syllabusScrollRef.current;
    if (!scrollEl) return;
    try {
      window.sessionStorage.setItem(
        scrollStorageKey,
        String(scrollEl.scrollTop)
      );
    } catch {}
  };

  const handleSyllabusScroll = () => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
    }
    scrollSaveTimerRef.current = window.setTimeout(() => {
      scrollSaveTimerRef.current = null;
      persistSyllabusScroll();
    }, 150);
  };

  const persistSidebarState = () => {
    persistSyllabusScroll();
    const preserved = preserveOpenSectionOverride(
      sectionOverrides,
      defaultOpenSectionKey
    );
    if (preserved !== sectionOverrides) {
      setPersistedSectionOverrides(sectionsStorageKey, preserved);
    }
  };

  const handleToggleSection = (groupKey: string, buttonEl: HTMLElement) => {
    const willOpen = !isSectionExpanded(
      sectionOverrides,
      groupKey,
      defaultOpenSectionKey
    );
    const base = preserveOpenSectionOverride(
      sectionOverrides,
      defaultOpenSectionKey
    );
    const next = toggleSectionOverride(base, groupKey, defaultOpenSectionKey);
    setPersistedSectionOverrides(sectionsStorageKey, next);
    if (willOpen) {
      scheduleButtonScrollIntoView(syllabusScrollRef.current, buttonEl);
    }
  };

  useEffect(() => {
    if (!isDrawerOpen || !activeLessonId) return;
    const rafId = window.requestAnimationFrame(() => {
      const container = drawerScrollRef.current;
      const activeEl = container?.querySelector<HTMLElement>(
        `[data-lesson-nav-id="${activeLessonId}"]`
      );
      activeEl?.scrollIntoView?.({ block: "center" });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isDrawerOpen, activeLessonId]);

  const handleSelectLesson = (lessonId: string, sectionKey: string) => {
    persistSyllabusScroll();
    const base = preserveOpenSectionOverride(
      sectionOverrides,
      defaultOpenSectionKey
    );
    let next = base;
    if (next[sectionKey]?.open === false) {
      next = { ...next };
      delete next[sectionKey];
    }
    if (next !== sectionOverrides) {
      setPersistedSectionOverrides(sectionsStorageKey, next);
    }
    onLessonNavigate?.(lessonId);
  };

  const renderDrawerHeader = (onClose: () => void) => (
    <div className="shrink-0 border-b border-border px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3.5 lg:pt-3.5">
      <div className="flex items-center justify-between gap-2">
        <Link
          href={topicPath(topic.slug)}
          prefetch={true}
          transitionTypes={activeView === "lesson" ? NAV_BACK : undefined}
          onClick={onClose}
          className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wider text-foreground transition-colors hover:text-[var(--editorial-accent)]"
          title={topic.title}
        >
          {topic.title}
        </Link>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Đóng danh sách bài học"
          className="size-9 text-muted-foreground hover:bg-[var(--editorial-sidebar-hover)] hover:text-foreground cursor-pointer sm:size-7"
        >
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh w-full flex-col">
      <SwipeBackNavigator
        href={activeView === "lesson" ? topicPath(topic.slug) : "/"}
        enabled={!isDrawerOpen}
        label={activeView === "lesson" ? `Về ${topic.title}` : "Về CGent"}
      />
      {activeView === "lesson" && (
        <FloatingMenuBubble
          visible={!isDrawerOpen}
          onOpen={() => {
            setMobileSheetTab(headings.length > 0 ? "outline" : "lessons");
            setIsDrawerOpen(true);
          }}
          label="Mở mục lục bài học"
        />
      )}
      <LectureDesktopHeader
        topic={topic}
        activeView={activeView}
        canWrite={canWrite}
        isAbotSidebarOpen={isAbotSidebarOpen}
        collapseLeftNav={collapseLeftNav}
        sidebarHeaderAction={sidebarHeaderAction}
        onOpenDrawer={() => setIsDrawerOpen(true)}
      />

      <div className="w-full flex-1 overflow-x-clip">
        <div className="flex min-h-dvh w-full lg:min-h-[calc(100dvh-3.5rem)]">
          {!collapseLeftNav && (
            <aside className="hidden lg:flex lg:w-66 shrink-0 sticky top-14 h-[calc(100dvh-3.5rem)] flex-col border-r border-border bg-[var(--editorial-sidebar)] lg:[view-transition-name:lecture-left-sidebar]">
              <div
                ref={syllabusScrollRef}
                onScroll={handleSyllabusScroll}
                className="flex-1 overflow-y-auto no-scrollbar px-3 py-6"
              >
                <LectureSyllabusNav
                  topicSlug={topic.slug}
                  siblingGroups={siblingGroups}
                  activeView={activeView}
                  activeLessonId={activeLessonId}
                  defaultOpenSectionKey={defaultOpenSectionKey}
                  sectionOverrides={sectionOverrides}
                  canWrite={canWrite}
                  ownerStatusById={ownerStatusById}
                  headings={headings}
                  activeHeadingId={activeHeadingId}
                  onJumpHeading={jumpToHeading}
                  onToggleSection={handleToggleSection}
                  onSelectLesson={handleSelectLesson}
                />
              </div>
            </aside>
          )}

          <div className="relative flex min-w-0 flex-1 flex-col">
            <main
              id="main-content"
              className={cn(
                "flex w-full flex-1 justify-center gap-10 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pt-8 lg:pb-20 xl:gap-12",
                isAbotSidebarOpen
                  ? "px-4 sm:px-6 lg:px-8"
                  : "px-4 sm:px-6 lg:px-10"
              )}
            >
              <article
                {...articleDataAttributes}
                aria-busy={isTransitioning || undefined}
                className={cn(
                  "min-w-0 w-full transition-opacity duration-200 ease-out motion-reduce:transition-none",
                  isAbotSidebarOpen ? "max-w-none" : "max-w-180",
                  isTransitioning ? "opacity-65" : "opacity-100"
                )}
              >
                {children}

                <LecturePager
                  prev={
                    prevLink
                      ? {
                          ...prevLink,
                          onClick: () => {
                            persistSidebarState();
                            prevLink.onClick?.();
                          },
                        }
                      : undefined
                  }
                  next={
                    nextLink
                      ? {
                          ...nextLink,
                          onClick: () => {
                            persistSidebarState();
                            nextLink.onClick?.();
                          },
                        }
                      : undefined
                  }
                />
              </article>
            </main>
          </div>
        </div>
      </div>

      <Sheet
        open={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        side={isMobile ? "bottom" : "left"}
        swipeToClose={!isMobile}
        label={hasOutlineTab ? "Mục lục bài học" : topic.title}
        className={cn(
          "roadmap-theme bg-[var(--editorial-sidebar)] p-0",
          !isMobile && "max-w-xs"
        )}
      >
        {isMobile ? (
          <MobileSheetHeader
            topicSlug={topic.slug}
            topicTitle={topic.title}
            activeTab={activeSheetTab}
            hasOutlineTab={hasOutlineTab}
            onSelectTab={setMobileSheetTab}
            onClose={() => setIsDrawerOpen(false)}
          />
        ) : (
          renderDrawerHeader(() => setIsDrawerOpen(false))
        )}
        <div
          ref={drawerScrollRef}
          className="flex-1 overflow-y-auto overscroll-contain px-3 py-3"
        >
          {activeSheetTab === "outline" ? (
            <SidebarLessonToc
              headings={headings}
              activeHeadingId={activeHeadingId}
              onJump={jumpToHeading}
              onAfterJump={() => setIsDrawerOpen(false)}
              density="comfortable"
            />
          ) : (
            <LectureSyllabusNav
              topicSlug={topic.slug}
              siblingGroups={siblingGroups}
              activeView={activeView}
              activeLessonId={activeLessonId}
              defaultOpenSectionKey={defaultOpenSectionKey}
              sectionOverrides={sectionOverrides}
              canWrite={canWrite}
              ownerStatusById={ownerStatusById}
              headings={headings}
              activeHeadingId={activeHeadingId}
              onJumpHeading={jumpToHeading}
              onToggleSection={handleToggleSection}
              onSelectLesson={handleSelectLesson}
              onAfterNavigate={() => setIsDrawerOpen(false)}
              density="comfortable"
              showInlineToc={!hasOutlineTab}
            />
          )}
        </div>
        {(!isMobile || activeSheetTab === "lessons") && (
          <div className="shrink-0 border-t border-border px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] lg:hidden">
            <div className="grid grid-cols-2 gap-1.5">
              <Link
                href="/"
                prefetch={true}
                transitionTypes={NAV_BACK}
                onClick={() => setIsDrawerOpen(false)}
                className="inline-flex min-h-10 items-center justify-center rounded-lg px-3 text-sm font-medium text-foreground transition-colors hover:bg-[var(--editorial-sidebar-hover)]"
              >
                Topics
              </Link>
              <Link
                href={NEWS_PATH}
                prefetch={true}
                transitionTypes={NAV_FORWARD}
                onClick={() => setIsDrawerOpen(false)}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-[var(--editorial-sidebar-hover)] hover:text-foreground"
              >
                <Newspaper className="size-4" aria-hidden="true" />
                <span>News</span>
              </Link>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
