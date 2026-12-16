"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Clock,
  MoreHorizontal,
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
  onOpenSizeSheet: () => void;
  onSelectTopic: (slug: string | null) => void;
  onOpenRowMenu: (item: DigestReviewItem) => void;
  onStartSession: () => void;
}

function renderPrimaryBottomAction(props: {
  overview: DigestOverview;
  hasPrompts: boolean;
  plannedCount: number;
  firstReviewItem: DigestReviewItem | undefined;
  isLoading: boolean;
  onStartSession: () => void;
  onOpenSizeSheet: () => void;
  onRetry: () => void;
}) {
  const {
    overview,
    hasPrompts,
    plannedCount,
    firstReviewItem,
    isLoading,
    onStartSession,
    onOpenSizeSheet,
    onRetry,
  } = props;

  if (overview.kind === "invalid_topic") {
    return null;
  }

  if (hasPrompts && plannedCount > 0) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            disabled={isLoading}
            onClick={onStartSession}
            data-testid="digest-start-btn"
            className="min-h-11 flex-1 rounded-xl text-sm font-semibold cursor-pointer"
          >
            {`Ôn nhẩm ${plannedCount} bài`}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            onClick={onOpenSizeSheet}
            data-testid="digest-size-btn"
            className="min-h-11 shrink-0 rounded-xl px-3.5 text-sm font-medium cursor-pointer"
          >
            Đổi số bài
          </Button>
        </div>
        <p className="text-center text-xs text-muted-foreground">
          Ôn nhẩm · không đổi lịch ôn
        </p>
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

function ReviewSectionCard({
  overview,
  visibleReviewItems,
  hiddenLoadedCount,
  now,
  onOpenRowMenu,
  onShowAllReview,
}: {
  overview: Extract<DigestOverview, { kind: "ready" }>;
  visibleReviewItems: DigestReviewItem[];
  hiddenLoadedCount: number;
  now: Date;
  onOpenRowMenu: (item: DigestReviewItem) => void;
  onShowAllReview: () => void;
}) {
  let reviewBody: React.ReactNode;
  if (overview.reviewableTotal === 0) {
    reviewBody = (
      <div className="mt-2.5 rounded-2xl border border-border bg-card px-4 py-4">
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
  } else if (visibleReviewItems.length === 0) {
    reviewBody = (
      <div className="mt-2.5 rounded-2xl border border-border bg-card px-4 py-4">
        <p className="text-sm font-medium text-foreground">
          Không còn bài có đoạn trích phù hợp trong phần tiếp theo.
        </p>
      </div>
    );
  } else {
    reviewBody = (
      <div className="mt-2.5 overflow-hidden rounded-2xl border border-border bg-card">
        <ul className="divide-y divide-border">
          {visibleReviewItems.map((item) => (
            <li
              key={item.id}
              className="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5"
            >
              <div className="min-w-0 flex-1">
                <Link
                  href={lessonPath(item.roadmapSlug, item.slug)}
                  className="block truncate text-sm font-medium text-foreground transition-colors hover:text-[var(--editorial-accent)]"
                >
                  {item.title}
                </Link>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  {!overview.activeTopic && <span>{item.roadmapTitle}</span>}
                  <span
                    suppressHydrationWarning
                    className={cn(
                      "tabular-nums",
                      item.bucket === "due" && "text-foreground"
                    )}
                  >
                    {formatDigestDueLabel(item.bucket, item.nextReviewAt, now)}
                  </span>
                  {!item.prompt && <span>Thiếu trích đoạn</span>}
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Thao tác cho bài ${item.title}`}
                onClick={() => onOpenRowMenu(item)}
                className="min-h-11 min-w-11 shrink-0 rounded-xl cursor-pointer"
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </Button>
            </li>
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
          visibleReviewItems.length > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {`Hiển thị ${visibleReviewItems.length} / ${overview.reviewableTotal} bài ưu tiên nhất`}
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

      <div className="mt-2.5 overflow-hidden rounded-2xl border border-border bg-card">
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
  onOpenSizeSheet,
  onSelectTopic,
  onOpenRowMenu,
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
  const plannedCount = Math.min(sessionSize, eligiblePromptItems.length);
  const visibleReviewItems = showAllReview
    ? allReviewItems
    : allReviewItems.slice(0, DIGEST_INITIAL_VISIBLE_COUNT);
  const hiddenLoadedCount = Math.max(
    0,
    allReviewItems.length - visibleReviewItems.length
  );

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-180 flex-col bg-background text-foreground">
      <header className="shrink-0 border-b border-border/80 bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-6">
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
      </header>

      <main id="main-content" className="flex-1 space-y-6 px-4 py-5 sm:px-6">
        {resumeError && (
          <section
            aria-label="Phiên ôn đang tạm giữ"
            className="rounded-2xl border border-border bg-card p-4"
          >
            <p className="text-sm font-medium text-foreground">{resumeError}</p>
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
            className="rounded-2xl border border-border bg-card p-5 text-center"
          >
            <AlertCircle
              className="mx-auto size-6 text-destructive"
              aria-hidden="true"
            />
            <p className="mt-2 text-sm font-medium text-foreground">{error}</p>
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

        {!error && overview?.kind === "invalid_topic" && (
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              {`Topic “${overview.requestedTopicSlug}” không tồn tại`}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Không tự động chuyển sang toàn bộ kho để tránh trộn bài ngoài phạm
              vi bạn chọn.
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
            <section className="rounded-2xl border border-dashed border-border bg-card p-6 text-center">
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
              visibleReviewItems={visibleReviewItems}
              hiddenLoadedCount={hiddenLoadedCount}
              now={now}
              onOpenRowMenu={onOpenRowMenu}
              onShowAllReview={() => setShowAllReview(true)}
            />
            <NextLearningSectionCard overview={readyOverview} now={now} />
          </>
        )}
      </main>

      {!error && overview && overview.kind === "ready" && (
        <footer className="sticky bottom-0 shrink-0 border-t border-border/80 bg-card px-4 pt-3 pb-[calc(4.75rem+env(safe-area-inset-bottom))] sm:px-6 lg:pb-4">
          {renderPrimaryBottomAction({
            overview,
            hasPrompts: eligiblePromptItems.length > 0,
            plannedCount,
            firstReviewItem: overview.reviewItems[0],
            isLoading,
            onStartSession,
            onOpenSizeSheet,
            onRetry,
          })}
        </footer>
      )}
    </div>
  );
}
