"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BookOpen,
  CalendarCheck,
  ChevronRight,
  Newspaper,
  Plus,
  Search,
} from "lucide-react";
import type {
  PublicationTopicSummary,
  RecentLessonSummary,
} from "@/lib/roadmap/queries";
import { formatFriendlyTime } from "@/lib/roadmap/date-utils";
import type { CreateRoadmapDto } from "@/lib/roadmap/types";
import { useCanWrite } from "@/hooks/use-can-write";
import { MOBILE_VIEWPORT_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { NEWS_PATH } from "@/lib/news/paths";
import { NAV_FORWARD } from "@/lib/navigation/transition-types";
import { triggerAbotPrompt } from "@/lib/roadmap/abot-trigger";
import { lessonPath, topicPath } from "@/lib/roadmap/paths";
import { ENABLE_SEARCH_FEATURES } from "@/lib/search/feature-flag";
import { openGlobalSearch } from "@/lib/search/search-controller";
import { Button } from "@/components/ui/button";
import { CGentLogo } from "@/components/ui/cgent-logo";
import { CountUpNumber } from "@/components/ui/count-up-number";
import { DesignMenu } from "@/components/design-menu";
import { cn } from "@/lib/utils";
import {
  clearDeletedTopicSlug,
  getDeletedLessonIdsSnapshot,
  getDeletedTopicSlugsSnapshot,
  getEmptyPendingSet,
  markRoadmapRefreshPending,
  reconcileDeletedLessonIds,
  reconcileDeletedTopicSlugs,
  recordPendingDeletion,
  subscribePendingWrites,
} from "@/lib/roadmap/pending-write";
import {
  NEWS_BRAND_ICON_SRC,
  NEWS_BRAND_ICON_SRCSET,
} from "@/lib/pwa/brand-assets";
import * as roadmapService from "@/logic/roadmap/roadmapService";
import { CreateTopicModal } from "./CreateTopicModal";
import { OwnerActionStrip } from "./OwnerActionStrip";
import type { OwnerActionSignalsDto } from "@/lib/roadmap/owner-signals";
import { usePendingRoadmapRefresh } from "./usePendingRoadmapRefresh";
import type { RoadmapUpdatedEventDetail } from "./useTopicOwnerStatuses";

interface NewsMetricsSummary {
  inbox: number;
  saved: number;
  total: number;
}

interface PublicationHomeProps {
  topics: PublicationTopicSummary[];
  recentLessons: RecentLessonSummary[];
  totalLessons?: number;
  newsMetrics?: NewsMetricsSummary;
  ownerActionSignals?: OwnerActionSignalsDto;
  initialCanWrite?: boolean;
}

interface MetricSplitPairProps {
  leftValue: number;
  leftLabel: string;
  rightValue: number;
  rightLabel: string;
}

/** Two-column divided stat row inside a Home overview metric card. */
function MetricSplitPair({
  leftValue,
  leftLabel,
  rightValue,
  rightLabel,
}: MetricSplitPairProps) {
  return (
    <div className="mt-3 grid grid-cols-2 divide-x divide-border">
      <div className="min-w-0 pr-2.5 sm:pr-4">
        <p className="text-xl font-semibold leading-tight tabular-nums tracking-tight text-foreground sm:text-2xl">
          <CountUpNumber value={leftValue} />
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {leftLabel}
        </p>
      </div>
      <div className="min-w-0 pl-3 sm:pl-4">
        <p className="text-xl font-semibold leading-tight tabular-nums tracking-tight text-foreground sm:text-2xl">
          <CountUpNumber value={rightValue} />
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {rightLabel}
        </p>
      </div>
    </div>
  );
}

export function PublicationHome({
  topics,
  recentLessons,
  totalLessons = 0,
  newsMetrics,
  ownerActionSignals,
  initialCanWrite,
}: PublicationHomeProps) {
  const router = useRouter();
  const canWrite = useCanWrite(initialCanWrite);
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const canMutate = canWrite && !isMobile;
  const [isCreateTopicOpen, setIsCreateTopicOpen] = useState(false);

  usePendingRoadmapRefresh("/");
  const deletedLessonIds = useSyncExternalStore(
    subscribePendingWrites,
    getDeletedLessonIdsSnapshot,
    getEmptyPendingSet
  );
  const deletedTopicSlugs = useSyncExternalStore(
    subscribePendingWrites,
    getDeletedTopicSlugsSnapshot,
    getEmptyPendingSet
  );

  useEffect(() => {
    reconcileDeletedTopicSlugs(topics.map((t) => t.slug));
  }, [topics]);

  const prevRecentRef = useRef(recentLessons);
  useEffect(() => {
    if (prevRecentRef.current === recentLessons) return;
    prevRecentRef.current = recentLessons;
    reconcileDeletedLessonIds(recentLessons.map((l) => l.id));
  }, [recentLessons]);

  const visibleTopics = useMemo(
    () =>
      deletedTopicSlugs.size === 0
        ? topics
        : topics.filter((t) => !deletedTopicSlugs.has(t.slug)),
    [topics, deletedTopicSlugs]
  );

  const visibleRecentLessons = useMemo(
    () =>
      deletedTopicSlugs.size === 0 && deletedLessonIds.size === 0
        ? recentLessons
        : recentLessons.filter(
            (l) =>
              !deletedTopicSlugs.has(l.topicSlug) &&
              !deletedLessonIds.has(l.id)
          ),
    [recentLessons, deletedTopicSlugs, deletedLessonIds]
  );

  const removedLessonCount = useMemo(() => {
    if (deletedTopicSlugs.size === 0 && deletedLessonIds.size === 0) return 0;
    const removedByTopic = topics.reduce(
      (sum, t) => (deletedTopicSlugs.has(t.slug) ? sum + t.lessonCount : sum),
      0
    );
    const removedStandaloneLessons = recentLessons.reduce(
      (sum, l) =>
        !deletedTopicSlugs.has(l.topicSlug) && deletedLessonIds.has(l.id)
          ? sum + 1
          : sum,
      0
    );
    return removedByTopic + removedStandaloneLessons;
  }, [topics, recentLessons, deletedTopicSlugs, deletedLessonIds]);

  const visibleTotalLessons = Math.max(0, totalLessons - removedLessonCount);

  useEffect(() => {
    const handleUpdate = (event: Event) => {
      const detail = (
        event as CustomEvent<RoadmapUpdatedEventDetail | undefined>
      ).detail;
      recordPendingDeletion(detail);
      if (detail?.skipRefresh) return;
      router.refresh();
    };
    window.addEventListener("roadmap:updated", handleUpdate);
    return () => window.removeEventListener("roadmap:updated", handleUpdate);
  }, [router]);

  const handleCreateTopic = async (payload: CreateRoadmapDto) => {
    const { roadmap: created } = await roadmapService.createRoadmap(payload);
    if (created?.slug) {
      clearDeletedTopicSlug(created.slug);
      markRoadmapRefreshPending({ originRouteKey: "/" });
    }
    window.dispatchEvent(
      new CustomEvent("roadmap:updated", {
        detail: { skipRefresh: Boolean(created?.slug) },
      })
    );
    if (created?.slug) {
      router.push(topicPath(created.slug));
    }
  };

  return (
    <div className="roadmap-theme min-h-dvh bg-background text-foreground flex flex-col">
      <header className="shrink-0 border-b border-border/80 bg-background">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2.5 px-4 sm:h-15 sm:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- static small PWA icon rendered as splash target */}
            <img
              data-splash-target=""
              src={NEWS_BRAND_ICON_SRC}
              srcSet={NEWS_BRAND_ICON_SRCSET}
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              decoding="async"
              className="size-8 shrink-0 rounded-full object-contain sm:size-9"
            />
            <div className="min-w-0">
              <h1 className="leading-none">
                <CGentLogo />
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {canWrite && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  data-testid="home-digest-btn"
                  onClick={() => triggerAbotPrompt("/digest")}
                  aria-label="Bản tin ôn tập (/digest)"
                  title="Mở bản tin ôn tập FSRS-lite (/digest)"
                  className="h-9 cursor-pointer gap-1.5 bg-card px-2.5 text-xs font-medium sm:px-3"
                >
                  <CalendarCheck
                    className="size-4 shrink-0 text-[var(--editorial-accent)] sm:size-3.5"
                    aria-hidden="true"
                  />
                  <span>Digest</span>
                </Button>
                {ENABLE_SEARCH_FEATURES && (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={openGlobalSearch}
                    aria-label="Tìm kiếm nhanh (Cmd+K)"
                    className="size-9 cursor-pointer bg-card px-0 text-xs sm:w-auto sm:px-3"
                  >
                    <Search className="size-4 text-muted-foreground sm:size-3.5" />
                    <span className="hidden sm:inline">Tìm kiếm</span>
                    <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground sm:inline">
                      ⌘K
                    </kbd>
                  </Button>
                )}
                {canMutate && (
                  <Button
                    type="button"
                    size="lg"
                    onClick={() => setIsCreateTopicOpen(true)}
                    aria-label="Tạo topic"
                    className="hidden h-9 cursor-pointer px-3 text-xs md:inline-flex"
                  >
                    <Plus className="size-3.5" />
                    <span>Tạo topic</span>
                  </Button>
                )}
              </>
            )}
            <DesignMenu triggerClassName="size-9" />
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl flex-1 px-4 pt-3.5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-8 sm:pt-7 lg:pb-20"
      >
        {canWrite && (
          <div className="sm:hidden">
            <Link
              href={NEWS_PATH}
              prefetch={true}
              transitionTypes={NAV_FORWARD}
              className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/70 px-3.5 py-2.5 transition-[border-color,background-color,transform] duration-150 ease-out hover:border-foreground/20 hover:bg-secondary active:scale-[0.99]"
            >
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <Newspaper
                  className="size-4 shrink-0 text-[var(--editorial-accent)]"
                  aria-hidden="true"
                />
                <span className="font-semibold text-foreground">News</span>
                <span aria-hidden="true" className="text-muted-foreground">
                  ·
                </span>
                <span className="truncate tabular-nums text-muted-foreground">
                  {newsMetrics
                    ? `${newsMetrics.inbox} chờ xử lý · ${newsMetrics.saved} đã lưu`
                    : "Mở hộp tin"}
                </span>
              </div>
              <ArrowUpRight
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </Link>
          </div>
        )}

        <section
          aria-label="Tổng quan"
          className={cn(
            "hidden sm:grid sm:gap-4",
            canWrite ? "sm:grid-cols-2" : "sm:grid-cols-1"
          )}
        >
          <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-border bg-secondary/70 p-3.5 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <BookOpen
                  className="size-3.5 shrink-0 text-[var(--editorial-accent)] sm:size-4"
                  aria-hidden="true"
                />
                <span className="truncate">Topics &amp; Lesson</span>
              </span>
            </div>
            <MetricSplitPair
              leftValue={visibleTopics.length}
              leftLabel="topics"
              rightValue={visibleTotalLessons}
              rightLabel="bài học"
            />
          </div>

          {canWrite && (
            <Link
              href={NEWS_PATH}
              prefetch={true}
              transitionTypes={NAV_FORWARD}
              className="group flex min-w-0 flex-col justify-between rounded-2xl border border-border bg-secondary/70 p-3.5 transition-[border-color,background-color,transform] duration-150 ease-out hover:border-foreground/20 hover:bg-secondary active:scale-[0.99] sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Newspaper
                    className="size-3.5 shrink-0 text-[var(--editorial-accent)] sm:size-4"
                    aria-hidden="true"
                  />
                  <span className="truncate">News</span>
                </span>
                <ArrowUpRight
                  className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </div>
              {newsMetrics ? (
                <MetricSplitPair
                  leftValue={newsMetrics.inbox}
                  leftLabel="chờ xử lý"
                  rightValue={newsMetrics.saved}
                  rightLabel="đã lưu"
                />
              ) : (
                <div className="mt-3">
                  <p className="text-xl font-semibold leading-tight tabular-nums tracking-tight text-foreground sm:text-2xl">
                    —
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    Mở hộp tin
                  </p>
                </div>
              )}
            </Link>
          )}
        </section>

        {canWrite && ownerActionSignals && (
          <OwnerActionStrip signals={ownerActionSignals} />
        )}

        {visibleRecentLessons.length > 0 && (
          <section className="mt-3.5 sm:mt-7" aria-label="Tiếp tục đọc">
            <Link
              href={lessonPath(
                visibleRecentLessons[0].topicSlug,
                visibleRecentLessons[0].slug
              )}
              prefetch={true}
              transitionTypes={NAV_FORWARD}
              className="group flex flex-col gap-1.5 rounded-2xl border border-border bg-card px-3.5 py-3 shadow-2xs transition-[border-color,background-color,transform] duration-150 ease-out hover:border-foreground/20 hover:bg-secondary/30 active:scale-[0.995] sm:gap-2.5 sm:px-5 sm:py-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  <Bookmark
                    className="size-3 shrink-0 fill-current"
                    aria-hidden="true"
                  />
                  <span>Tiếp tục đọc</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {formatFriendlyTime(visibleRecentLessons[0].updatedAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-base font-semibold tracking-tight text-foreground transition-colors group-hover:text-primary sm:text-lg">
                    {visibleRecentLessons[0].title}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {visibleRecentLessons[0].topicTitle}
                    {visibleRecentLessons[0].description && (
                      <span className="hidden sm:inline">
                        {" · "}
                        {visibleRecentLessons[0].description}
                      </span>
                    )}
                  </p>
                </div>
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-primary transition-[background-color,color,transform] duration-150 group-hover:bg-primary group-hover:text-primary-foreground group-hover:translate-x-0.5">
                  <ArrowRight className="size-4" aria-hidden="true" />
                </span>
              </div>
            </Link>
          </section>
        )}

        <section className="mt-6 sm:mt-10" aria-labelledby="topics-heading">
          <div className="flex items-baseline justify-between gap-2">
            <h2
              id="topics-heading"
              className="scroll-mt-6 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Topics
            </h2>
            <span className="text-xs tabular-nums text-muted-foreground sm:hidden">
              {visibleTopics.length} topics · {visibleTotalLessons} bài
            </span>
          </div>

          {visibleTopics.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
              <p className="text-sm text-muted-foreground">
                Chưa có Topic nào.
              </p>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:mt-4 sm:auto-rows-fr sm:grid-cols-2 sm:gap-3.5 lg:grid-cols-3">
              {visibleTopics.map((topic) => (
                <Link
                  key={topic.slug}
                  href={topicPath(topic.slug)}
                  prefetch={true}
                  transitionTypes={NAV_FORWARD}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-[border-color,background-color,transform] duration-150 ease-out hover:border-foreground/25 hover:bg-secondary/40 active:scale-[0.99] sm:rounded-2xl sm:py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold tracking-tight text-foreground transition-colors group-hover:text-[var(--editorial-accent)] sm:text-base">
                      {topic.title}
                    </h3>
                    <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                      {topic.lessonCount} bài · {topic.sectionNames.length} mục
                    </p>
                  </div>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </div>
          )}
        </section>

        {visibleRecentLessons.length > 1 && (
          <section
            className="mt-7 sm:mt-10"
            aria-labelledby="recent-lessons-heading"
          >
            <h2
              id="recent-lessons-heading"
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Mới cập nhật
            </h2>

            <div className="editorial-paper mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {visibleRecentLessons.slice(1).map((lesson) => (
                <Link
                  key={lesson.id}
                  href={lessonPath(lesson.topicSlug, lesson.slug)}
                  prefetch={true}
                  transitionTypes={NAV_FORWARD}
                  className="group flex flex-col gap-0.5 px-4 py-3 text-sm transition-colors duration-150 hover:bg-muted/60 active:bg-muted sm:flex-row sm:items-baseline sm:justify-between sm:gap-4 sm:px-5"
                >
                  <div className="min-w-0 sm:truncate">
                    <span className="font-medium text-foreground transition-colors group-hover:text-[var(--editorial-accent)]">
                      {lesson.title}
                    </span>
                    <span className="hidden text-xs text-muted-foreground sm:ml-2 sm:inline">
                      {lesson.topicTitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground sm:shrink-0">
                    <span className="sm:hidden">{lesson.topicTitle} ·</span>
                    <span>{formatFriendlyTime(lesson.updatedAt)}</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <CreateTopicModal
        isOpen={canMutate && isCreateTopicOpen}
        onClose={() => setIsCreateTopicOpen(false)}
        onSubmit={handleCreateTopic}
      />
    </div>
  );
}
