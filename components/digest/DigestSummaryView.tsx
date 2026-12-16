"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { BookOpen, ClipboardCheck, Home, Undo2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { DigestReviewItem } from "@/lib/roadmap/digest-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { cn } from "@/lib/utils";

interface DigestSummaryViewProps {
  total: number;
  viewedItems: DigestReviewItem[];
  deferredItems: DigestReviewItem[];
  outsideRemaining: number;
  hasMore: boolean;
  isPending: boolean;
  error: string | null;
  nextBatchCount: number;
  canUndo: boolean;
  onUndo: () => void;
  onReviewDeferred: () => void;
  onStartNextBatch: () => void;
  onFinish: () => void;
}

function SummaryItemList({
  heading,
  items,
}: {
  heading: string;
  items: DigestReviewItem[];
}) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {heading}
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {items.map((item) => {
          const href = lessonPath(item.roadmapSlug, item.slug);
          return (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {item.title}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {item.roadmapTitle}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Link
                  href={href}
                  className={cn(
                    buttonVariants({ variant: "ghost", size: "sm" }),
                    "min-h-11 gap-1 px-3 text-xs"
                  )}
                >
                  <BookOpen className="size-3.5" aria-hidden="true" />
                  <span>Đọc</span>
                </Link>
                <Link
                  href={href}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "min-h-11 gap-1 px-3 text-xs"
                  )}
                >
                  <ClipboardCheck className="size-3.5" aria-hidden="true" />
                  <span>Làm Quiz</span>
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function DigestSummaryView({
  total,
  viewedItems,
  deferredItems,
  outsideRemaining,
  hasMore,
  isPending,
  error,
  nextBatchCount,
  canUndo,
  onUndo,
  onReviewDeferred,
  onStartNextBatch,
  onFinish,
}: DigestSummaryViewProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const hasDeferred = deferredItems.length > 0;
  const canContinue = nextBatchCount > 0 || hasMore || Boolean(error);
  const nextLabel = nextBatchCount
    ? `Mở lượt mới (${nextBatchCount} bài)`
    : "Tải lượt tiếp theo";

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-180 flex-col bg-background text-foreground">
      <header className="shrink-0 border-b border-border/80 bg-background px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 sm:px-6">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-xl font-semibold tracking-tight text-foreground outline-none"
        >
          Hết lượt ôn nhẩm
        </h1>
        <p
          data-testid="digest-summary-line"
          className="mt-1.5 text-sm tabular-nums text-muted-foreground"
        >
          {`Đã xem ${viewedItems.length}/${total} · Để sau ${deferredItems.length} · Chưa đổi lịch ôn`}
        </p>
        {error && (
          <p role="alert" className="mt-1.5 text-xs text-destructive">
            {error}
          </p>
        )}
        {!error && !hasMore && outsideRemaining > 0 && (
          <p className="mt-1 text-xs tabular-nums text-muted-foreground">
            {`Còn ${outsideRemaining} bài khác`}
          </p>
        )}
      </header>

      <main id="main-content" className="flex-1 space-y-6 px-4 py-5 sm:px-6">
        {canUndo && (
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={onUndo}
            data-testid="digest-summary-undo-btn"
            className="min-h-11 w-full gap-2 rounded-xl text-sm font-medium cursor-pointer"
          >
            <Undo2 className="size-4" aria-hidden="true" />
            <span>Hoàn tác thao tác cuối</span>
          </Button>
        )}

        <SummaryItemList heading="Để sau" items={deferredItems} />
        <SummaryItemList heading="Đã xem" items={viewedItems} />
      </main>

      <footer className="sticky bottom-0 shrink-0 border-t border-border/80 bg-card px-4 pt-3 pb-[calc(4.75rem+env(safe-area-inset-bottom))] sm:px-6 lg:pb-4">
        <div className="space-y-2">
          {hasDeferred && (
            <Button
              type="button"
              disabled={isPending}
              onClick={onReviewDeferred}
              data-testid="digest-review-deferred-btn"
              className="min-h-11 w-full rounded-xl text-sm font-semibold cursor-pointer"
            >
              {`Xem lại ${deferredItems.length} bài`}
            </Button>
          )}
          {!hasDeferred && canContinue && (
            <Button
              type="button"
              disabled={isPending}
              onClick={onStartNextBatch}
              data-testid="digest-next-batch-btn"
              className="min-h-11 w-full rounded-xl text-sm font-semibold cursor-pointer"
            >
              {error ? "Thử lại" : nextLabel}
            </Button>
          )}
          {!hasDeferred && !canContinue && (
            <Button
              type="button"
              disabled={isPending}
              onClick={onFinish}
              data-testid="digest-finish-btn"
              className="min-h-11 w-full rounded-xl text-sm font-semibold cursor-pointer"
            >
              Kết thúc
            </Button>
          )}

          <div className="grid grid-cols-2 gap-2">
            {(hasDeferred || canContinue) && (
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={onFinish}
                data-testid="digest-finish-btn"
                className="min-h-11 rounded-xl text-sm font-medium cursor-pointer"
              >
                Kết thúc
              </Button>
            )}
            <Link
              href="/"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "min-h-11 gap-1.5 rounded-xl text-sm font-medium",
                !hasDeferred && !canContinue && "col-span-2"
              )}
            >
              <Home className="size-4" aria-hidden="true" />
              <span>Về trang chủ</span>
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
