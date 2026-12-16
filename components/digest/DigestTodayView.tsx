"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  Clock,
  RefreshCw,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  formatDigestDueLabel,
  formatDigestLearningLabel,
  formatDigestUpcomingLabel,
} from "@/lib/roadmap/digest-order";
import {
  DIGEST_INITIAL_VISIBLE_COUNT,
  type DigestOverview,
  type DigestReviewItem,
  type DigestSessionSize,
} from "@/lib/roadmap/digest-types";
import { lessonPath, topicPath } from "@/lib/roadmap/paths";
import { cn } from "@/lib/utils";

interface DigestTodayViewProps {
  mixed: boolean;
  onModeChange: (value: boolean) => void;
  overview: DigestOverview | null;
  error: string | null;
  resumeError: string | null;
  resumeNotice: string | null;
  isLoading: boolean;
  sessionSize: DigestSessionSize;
  onRetry: () => void;
  onRetryResume: () => void;
  onDiscardSavedSession: () => void;
  onDismissNotice: () => void;
  onOpenTopicSheet: () => void;
  onSelectSize: (size: DigestSessionSize) => void;
  onSelectTopic: (slug: string | null) => void;
  onStartSingle: (item: DigestReviewItem) => void;
  onStartSession: () => void;
}

function TodaySkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải danh sách ôn tập"
      className="space-y-4"
    >
      <div className="skeleton-shimmer h-4 w-24 rounded-full" />
      <div className="editorial-paper divide-y divide-border rounded-2xl border border-border bg-card px-4">
        <div className="flex items-center justify-between py-4">
          <div className="skeleton-shimmer h-5 w-44 rounded-full" />
          <div className="skeleton-shimmer h-4 w-20 rounded-full" />
        </div>
        <div className="flex items-center justify-between py-4">
          <div className="skeleton-shimmer h-5 w-36 rounded-full" />
          <div className="skeleton-shimmer h-4 w-16 rounded-full" />
        </div>
        <div className="flex items-center justify-between py-4">
          <div className="skeleton-shimmer h-5 w-40 rounded-full" />
          <div className="skeleton-shimmer h-4 w-20 rounded-full" />
        </div>
      </div>
    </div>
  );
}

function SessionSizeToggle({
  sessionSize,
  disabled,
  onSelectSize,
}: {
  sessionSize: DigestSessionSize;
  disabled: boolean;
  onSelectSize: (size: DigestSessionSize) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Số bài mỗi lượt"
      className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted p-1"
    >
      {([1, 3] as const).map((size) => {
        const isSelected = sessionSize === size;
        return (
          <Button
            key={size}
            type="button"
            variant="ghost"
            size="sm"
            role="radio"
            aria-checked={isSelected}
            aria-label={`${size} bài mỗi lượt`}
            disabled={disabled}
            onClick={() => onSelectSize(size)}
            data-testid={`digest-size-${size}`}
            className={cn(
              "min-h-9 min-w-9 rounded-full px-3 text-xs font-semibold cursor-pointer",
              isSelected
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {size}
          </Button>
        );
      })}
    </div>
  );
}

function PracticeControls({
  mixed,
  onModeChange,
}: {
  mixed: boolean;
  onModeChange: (value: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3">
      <Button
        type="button"
        variant="outline"
        className="min-h-11 gap-2 px-4 text-sm"
        aria-pressed={mixed}
        aria-label="Kết hợp câu hỏi và ôn nhẩm"
        onClick={() => onModeChange(!mixed)}
      >
        {mixed ? "Kết hợp" : "Chỉ ôn nhẩm"}{" "}
        <RefreshCw aria-hidden className="size-4" />
      </Button>
      <span className="text-xs text-muted-foreground">Không đổi lịch ôn</span>
    </div>
  );
}

function renderPrimaryBottomAction(props: {
  label: string;
  mixed: boolean;
  hasQuestions: boolean;
  onModeChange: (value: boolean) => void;
  overview: DigestOverview;
  hasPrompts: boolean;
  plannedCount: number;
  sessionSize: DigestSessionSize;
  firstReviewItem: DigestReviewItem | undefined;
  isLoading: boolean;
  onStartSession: () => void;
  onSelectSize: (size: DigestSessionSize) => void;
  onRetry: () => void;
}) {
  const {
    overview,
    hasPrompts,
    plannedCount,
    sessionSize,
    firstReviewItem,
    isLoading,
    onStartSession,
    onSelectSize,
    onRetry,
  } = props;

  if (overview.kind === "invalid_topic") {
    return null;
  }

  if (hasPrompts && plannedCount > 0) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2 sm:justify-center">
          <Button
            type="button"
            disabled={isLoading}
            onClick={onStartSession}
            data-testid="digest-start-btn"
            className="min-h-11 flex-1 rounded-xl text-sm font-semibold cursor-pointer sm:flex-none sm:min-w-52 sm:px-6"
          >
            {props.label}
          </Button>
          <SessionSizeToggle
            sessionSize={sessionSize}
            disabled={isLoading}
            onSelectSize={onSelectSize}
          />
        </div>
        {props.hasQuestions ? (
          <PracticeControls
            mixed={props.mixed}
            onModeChange={props.onModeChange}
          />
        ) : (
          <p className="text-center text-xs text-muted-foreground">
            Ôn nhẩm · không đổi lịch ôn
          </p>
        )}
      </div>
    );
  }

  if (overview.hasMoreCandidates) {
    return (
      <Button
        type="button"
        disabled={isLoading}
        onClick={onStartSession}
        className="min-h-11 w-full rounded-xl text-sm font-semibold cursor-pointer"
      >
        Tìm bài có đoạn trích
      </Button>
    );
  }

  if (overview.reviewableTotal > 0 && firstReviewItem) {
    return (
      <div className="space-y-2">
        <Link
          href={lessonPath(firstReviewItem.roadmapSlug, firstReviewItem.slug)}
          className={cn(
            buttonVariants({ variant: "default" }),
            "min-h-11 w-full rounded-xl text-sm font-semibold"
          )}
        >
          Mở bài trong Reader
        </Link>
        <p className="text-center text-xs text-muted-foreground">
          Các bài hiện tại chưa có đoạn trích văn bản phù hợp để nhẩm
        </p>
      </div>
    );
  }

  if (overview.reviewableTotal > 0) {
    return (
      <Button
        type="button"
        variant="outline"
        disabled={isLoading}
        onClick={onRetry}
        className="min-h-11 w-full rounded-xl text-sm font-semibold cursor-pointer"
      >
        Tải lại danh sách
      </Button>
    );
  }

  if (overview.learningItems[0]) {
    const firstLearning = overview.learningItems[0];
    return (
      <Link
        href={lessonPath(firstLearning.roadmapSlug, firstLearning.slug)}
        className={cn(
          buttonVariants({ variant: "default" }),
          "min-h-11 w-full rounded-xl text-sm font-semibold"
        )}
      >
        {`Học tiếp: ${firstLearning.title}`}
      </Link>
    );
  }

  if (overview.suggestedTarget) {
    const target = overview.suggestedTarget;
    return (
      <Link
        href={lessonPath(target.roadmapSlug, target.slug)}
        className={cn(
          buttonVariants({ variant: "default" }),
          "min-h-11 w-full rounded-xl text-sm font-semibold"
        )}
      >
        {`Bắt đầu: ${target.title}`}
      </Link>
    );
  }

  return (
    <Link
      href={overview.activeTopic ? topicPath(overview.activeTopic.slug) : "/"}
      className={cn(
        buttonVariants({ variant: "outline" }),
        "min-h-11 w-full rounded-xl text-sm font-semibold"
      )}
    >
      {overview.activeTopic ? `Mở ${overview.activeTopic.title}` : "Mở Roadmap"}
    </Link>
  );
}

function ReviewListRow({
  item,
  showTopicTitle,
  now,
  onStartSingle,
}: {
  item: DigestReviewItem;
  showTopicTitle: boolean;
  now: Date;
  onStartSingle: (item: DigestReviewItem) => void;
}) {
  const readerHref = lessonPath(item.roadmapSlug, item.slug);
  const dueLabel = formatDigestDueLabel(item.bucket, item.nextReviewAt, now);

  if (!item.prompt) {
    return (
      <li className="flex min-h-13 items-center justify-between gap-2">
        <Link
          href={readerHref}
          className="flex min-h-13 min-w-0 flex-1 items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">
              {item.title}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              {showTopicTitle && <span>{item.roadmapTitle}</span>}
              <span className="tabular-nums">{dueLabel}</span>
              <span>Thiếu trích đoạn</span>
            </div>
          </div>
          <ArrowUpRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </Link>
      </li>
    );
  }

  return (
    <li className="flex min-h-13 items-center">
      <Button
        type="button"
        variant="ghost"
        onClick={() => onStartSingle(item)}
        className="h-auto min-h-13 min-w-0 flex-1 flex-col items-start justify-center rounded-none px-4 py-2.5 text-left font-normal hover:bg-muted/50 cursor-pointer"
      >
        <span className="block w-full truncate text-sm font-medium text-foreground">
          {item.title}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {showTopicTitle && <span>{item.roadmapTitle}</span>}
          <span
            suppressHydrationWarning
            className={cn(
              "tabular-nums",
              item.bucket === "due" && "text-foreground"
            )}
          >
            {dueLabel}
          </span>
        </span>
      </Button>

      <Link
        href={readerHref}
        aria-label={`Mở ${item.title} trong Reader`}
        className={cn(
          buttonVariants({ variant: "ghost", size: "icon" }),
          "mr-1.5 min-h-10 min-w-10 shrink-0 rounded-xl text-muted-foreground hover:text-foreground"
        )}
      >
        <ArrowUpRight className="size-4" aria-hidden="true" />
      </Link>
    </li>
  );
}

function ReviewSectionCard({
  overview,
  visibleItems,
  promptlessItems,
  hiddenLoadedCount,
  now,
  onStartSingle,
  onShowAllReview,
}: {
  overview: Extract<DigestOverview, { kind: "ready" }>;
  visibleItems: DigestReviewItem[];
  promptlessItems: DigestReviewItem[];
  hiddenLoadedCount: number;
  now: Date;
  onStartSingle: (item: DigestReviewItem) => void;
  onShowAllReview: () => void;
}) {
  const [showPromptless, setShowPromptless] = useState(false);
  const showTopicTitle = !overview.activeTopic;

  let reviewBody: React.ReactNode;
  if (overview.reviewableTotal === 0) {
    reviewBody = (
      <div className="editorial-paper mt-2.5 rounded-2xl border border-border bg-card px-4 py-4">
        <p className="text-sm font-medium text-foreground">
          Chưa có bài đến hạn hoặc chưa có lịch.
        </p>
        {overview.nextUpcoming && (
          <p
            suppressHydrationWarning
            className="mt-1 text-xs text-muted-foreground"
          >
            {`Lịch tiếp theo: ${overview.nextUpcoming.title} (${formatDigestUpcomingLabel(overview.nextUpcoming.nextReviewAt, now)})`}
          </p>
        )}
      </div>
    );
  } else if (visibleItems.length === 0) {
    reviewBody = (
      <div className="editorial-paper mt-2.5 rounded-2xl border border-border bg-card px-4 py-4">
        <p className="text-sm font-medium text-foreground">
          Chưa có bài có nội dung phù hợp để ôn nhẩm.
        </p>
      </div>
    );
  } else {
    reviewBody = (
      <div className="editorial-paper mt-2.5 overflow-hidden rounded-2xl border border-border bg-card">
        <ul className="divide-y divide-border">
          {visibleItems.map((item) => (
            <ReviewListRow
              key={item.id}
              item={item}
              showTopicTitle={showTopicTitle}
              now={now}
              onStartSingle={onStartSingle}
            />
          ))}
        </ul>
        {hiddenLoadedCount > 0 && (
          <div className="border-t border-border px-4 py-2 text-right">
            <Button
              type="button"
              variant="ghost"
              onClick={onShowAllReview}
              className="min-h-11 px-3 text-xs font-medium text-[var(--editorial-accent)] cursor-pointer"
            >
              {`Xem thêm ${hiddenLoadedCount}`}
            </Button>
          </div>
        )}
        {promptlessItems.length > 0 && (
          <div className="border-t border-border">
            <Button
              type="button"
              variant="ghost"
              aria-expanded={showPromptless}
              onClick={() => setShowPromptless((prev) => !prev)}
              className="h-auto min-h-10 w-full justify-between rounded-none px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <span>{`${promptlessItems.length} bài chưa có đoạn trích`}</span>
              <ChevronDown
                className={cn(
                  "size-3.5 transition-transform",
                  showPromptless && "rotate-180"
                )}
                aria-hidden="true"
              />
            </Button>
            {showPromptless && (
              <ul className="divide-y divide-border border-t border-border bg-muted/25">
                {promptlessItems.map((item) => (
                  <ReviewListRow
                    key={item.id}
                    item={item}
                    showTopicTitle={showTopicTitle}
                    now={now}
                    onStartSingle={onStartSingle}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <section aria-labelledby="digest-review-heading">
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="digest-review-heading"
          className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Ôn trước
        </h2>
        {overview.reviewableTotal > overview.reviewItems.length &&
          visibleItems.length > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {`Hiển thị ${visibleItems.length} / ${overview.reviewableTotal} bài ưu tiên nhất`}
            </span>
          )}
      </div>
      {reviewBody}
    </section>
  );
}

function NextLearningSectionCard({
  overview,
  now,
}: {
  overview: Extract<DigestOverview, { kind: "ready" }>;
  now: Date;
}) {
  if (overview.learningItems.length === 0 && !overview.suggestedTarget) {
    return null;
  }
  return (
    <section aria-labelledby="digest-next-heading">
      <h2
        id="digest-next-heading"
        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
      >
        Học tiếp
      </h2>

      <div className="editorial-paper mt-2.5 overflow-hidden rounded-2xl border border-border bg-card">
        {overview.learningItems.length > 0 ? (
          <ul className="divide-y divide-border">
            {overview.learningItems.map((item) => (
              <li key={item.id}>
                <Link
                  href={lessonPath(item.roadmapSlug, item.slug)}
                  className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {item.title}
                    </p>
                    {!overview.activeTopic && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {item.roadmapTitle}
                      </p>
                    )}
                  </div>
                  <span
                    suppressHydrationWarning
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 text-xs tabular-nums",
                      item.isStale
                        ? "font-medium text-[var(--status-learning)]"
                        : "text-muted-foreground"
                    )}
                  >
                    {item.isStale && (
                      <Clock className="size-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {formatDigestLearningLabel(item.activeSince, now)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          overview.suggestedTarget && (
            <Link
              href={lessonPath(
                overview.suggestedTarget.roadmapSlug,
                overview.suggestedTarget.slug
              )}
              className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {overview.suggestedTarget.title}
                </p>
                {!overview.activeTopic && (
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {overview.suggestedTarget.roadmapTitle}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                Mục tiêu tiếp theo
              </span>
            </Link>
          )
        )}
      </div>
    </section>
  );
}

export function DigestTodayView({
  mixed,
  onModeChange,
  overview,
  error,
  resumeError,
  resumeNotice,
  isLoading,
  sessionSize,
  onRetry,
  onRetryResume,
  onDiscardSavedSession,
  onDismissNotice,
  onOpenTopicSheet,
  onSelectSize,
  onSelectTopic,
  onStartSingle,
  onStartSession,
}: DigestTodayViewProps) {
  const [showAllReview, setShowAllReview] = useState(false);

  const now = overview ? new Date(overview.nowIso) : new Date();
  const readyOverview = overview?.kind === "ready" ? overview : null;
  const activeTopicTitle = readyOverview?.activeTopic?.title ?? "Tất cả Topic";
  const allReviewItems = readyOverview?.reviewItems ?? [];
  const eligiblePromptItems = allReviewItems.filter(
    (item) => item.prompt !== null
  );
  const promptlessItems = allReviewItems.filter((item) => item.prompt === null);
  const primarySource =
    eligiblePromptItems.length > 0 ? eligiblePromptItems : allReviewItems;
  const plannedCount = Math.min(sessionSize, eligiblePromptItems.length);
  const hasQuestions = eligiblePromptItems
    .slice(0, plannedCount)
    .some((item) => item.practice);
  const visibleItems = showAllReview
    ? primarySource
    : primarySource.slice(0, DIGEST_INITIAL_VISIBLE_COUNT);
  const hiddenLoadedCount = Math.max(
    0,
    primarySource.length - visibleItems.length
  );

  return (
    <div className="flex min-h-dvh w-full flex-col bg-background text-foreground">
      <header className="shrink-0 border-b border-border/80 bg-card px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-6">
        <div className="mx-auto w-full max-w-2xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Link
                href="/"
                aria-label="Về trang chủ"
                className={cn(
                  buttonVariants({ variant: "ghost", size: "icon" }),
                  "min-h-11 min-w-11 shrink-0 rounded-xl"
                )}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Link>
              <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
                Hôm nay
              </h1>
            </div>

            {overview && (
              <Button
                type="button"
                variant="outline"
                disabled={isLoading}
                onClick={onOpenTopicSheet}
                data-testid="digest-topic-picker"
                className="min-h-11 max-w-48 gap-1.5 rounded-xl bg-card px-3 text-xs font-medium cursor-pointer"
              >
                <span className="truncate">{activeTopicTitle}</span>
                <ChevronDown
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Button>
            )}
          </div>

          {overview && overview.kind === "ready" && (
            <p
              data-testid="digest-metrics-line"
              className="mt-1.5 pl-13 text-sm tabular-nums text-muted-foreground"
            >
              {`${overview.dueCount} đến hạn · ${overview.unscheduledCount} chưa có lịch`}
            </p>
          )}
        </div>
      </header>

      <main id="main-content" className="flex-1 bg-muted/40 px-4 py-5 sm:px-6">
        <div className="mx-auto w-full max-w-2xl space-y-6">
          {resumeError && (
            <section
              aria-label="Phiên ôn đang tạm giữ"
              className="editorial-paper rounded-2xl border border-border bg-card p-4"
            >
              <p className="text-sm font-medium text-foreground">
                {resumeError}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={isLoading}
                  onClick={onRetryResume}
                  className="min-h-11 rounded-xl px-4 text-sm cursor-pointer"
                >
                  Thử tiếp tục lại
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isLoading}
                  onClick={onDiscardSavedSession}
                  className="min-h-11 rounded-xl px-4 text-sm cursor-pointer"
                >
                  Bắt đầu mới
                </Button>
              </div>
            </section>
          )}

          {resumeNotice && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/70 px-3.5 py-2.5 text-xs text-foreground"
            >
              <span>{resumeNotice}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onDismissNotice}
                className="min-h-9 shrink-0 px-2.5 text-xs cursor-pointer"
              >
                Đóng
              </Button>
            </div>
          )}

          {error && (
            <section
              role="alert"
              className="editorial-paper rounded-2xl border border-border bg-card p-5 text-center"
            >
              <AlertCircle
                className="mx-auto size-6 text-destructive"
                aria-hidden="true"
              />
              <p className="mt-2 text-sm font-medium text-foreground">
                {error}
              </p>
              <Button
                type="button"
                disabled={isLoading}
                onClick={onRetry}
                className="mt-4 min-h-11 gap-2 rounded-xl px-4 text-sm cursor-pointer"
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                <span>Thử lại</span>
              </Button>
            </section>
          )}

          {!error && !resumeError && overview === null && <TodaySkeleton />}

          {!error && overview?.kind === "invalid_topic" && (
            <section className="editorial-paper rounded-2xl border border-border bg-card p-5">
              <h2 className="text-base font-semibold text-foreground">
                {`Topic “${overview.requestedTopicSlug}” không tồn tại`}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Không tự động chuyển sang toàn bộ kho để tránh trộn bài ngoài
                phạm vi bạn chọn.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={isLoading}
                  onClick={() => onSelectTopic(null)}
                  className="min-h-11 rounded-xl px-4 text-sm cursor-pointer"
                >
                  Xem tất cả Topic
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isLoading}
                  onClick={onOpenTopicSheet}
                  className="min-h-11 rounded-xl px-4 text-sm cursor-pointer"
                >
                  Chọn Topic khác
                </Button>
              </div>
            </section>
          )}

          {!error &&
            overview?.kind === "ready" &&
            overview.totalLessonsInScope === 0 && (
              <section className="editorial-paper rounded-2xl border border-dashed border-border bg-card p-6 text-center">
                <p className="text-sm font-medium text-foreground">
                  Chưa có Lesson nào trong phạm vi này.
                </p>
                <Link
                  href={
                    overview.activeTopic
                      ? topicPath(overview.activeTopic.slug)
                      : "/"
                  }
                  className={cn(
                    buttonVariants({ variant: "outline" }),
                    "mt-4 min-h-11 rounded-xl px-4 text-sm"
                  )}
                >
                  Mở Roadmap
                </Link>
              </section>
            )}

          {!error && readyOverview && readyOverview.totalLessonsInScope > 0 && (
            <>
              <ReviewSectionCard
                overview={readyOverview}
                visibleItems={visibleItems}
                promptlessItems={
                  eligiblePromptItems.length > 0 ? promptlessItems : []
                }
                hiddenLoadedCount={hiddenLoadedCount}
                now={now}
                onStartSingle={onStartSingle}
                onShowAllReview={() => setShowAllReview(true)}
              />
              <NextLearningSectionCard overview={readyOverview} now={now} />
            </>
          )}
        </div>
      </main>

      {!error && overview && overview.kind === "ready" && (
        <footer className="sticky bottom-0 shrink-0 border-t border-border/80 bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
          <div className="mx-auto w-full max-w-2xl">
            {renderPrimaryBottomAction({
              mixed,
              onModeChange,
              hasQuestions,
              label: `${hasQuestions && mixed ? "Bắt đầu" : "Ôn nhẩm"} ${plannedCount} bài`,
              overview,
              hasPrompts: eligiblePromptItems.length > 0,
              plannedCount,
              sessionSize,
              firstReviewItem: overview.reviewItems[0],
              isLoading,
              onStartSession,
              onSelectSize,
              onRetry,
            })}
          </div>
        </footer>
      )}
    </div>
  );
}
