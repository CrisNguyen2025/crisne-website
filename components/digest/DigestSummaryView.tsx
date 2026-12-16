"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowUpRight, Home, Undo2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { DigestReviewItem } from "@/lib/roadmap/digest-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { cn } from "@/lib/utils";

interface DigestSummaryViewProps {
  practiceLine?: string;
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
      <ul className="editorial-paper divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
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
              <Link
                href={href}
                aria-label={`Mở bài ${item.title}`}
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "min-h-10 shrink-0 gap-1 rounded-xl px-3 text-xs font-medium"
                )}
              >
                <span>Mở bài</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function DigestSummaryView({
  practiceLine,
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
    <div className="flex min-h-dvh w-full flex-col bg-background text-foreground">
      <header className="shrink-0 border-b border-border/80 bg-card px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 sm:px-6">
        <div className="mx-auto w-full max-w-2xl">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-xl font-semibold tracking-tight text-foreground outline-none"
              >
                {practiceLine === undefined
                  ? "Hết lượt ôn nhẩm"
                  : "Hết lượt luyện tập"}
              </h1>
              <p
                data-testid="digest-summary-line"
                className="mt-1.5 text-sm tabular-nums text-muted-foreground"
              >
                {[
                  practiceLine ?? `Đã xem ${viewedItems.length}/${total}`,
                  `Để sau ${deferredItems.length}`,
                  "Chưa đổi lịch ôn",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>

            {canUndo && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={onUndo}
                data-testid="digest-summary-undo-btn"
                className="min-h-10 shrink-0 gap-1.5 rounded-xl px-3 text-xs font-medium cursor-pointer"
              >
                <Undo2 className="size-3.5" aria-hidden="true" />
                <span>Hoàn tác</span>
              </Button>
            )}
          </div>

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
        </div>
      </header>

      <main id="main-content" className="flex-1 bg-muted/40 px-4 py-5 sm:px-6">
        <div className="mx-auto w-full max-w-2xl space-y-6">
          <SummaryItemList heading="Để sau" items={deferredItems} />
          <SummaryItemList heading="Đã xem" items={viewedItems} />
        </div>
      </main>

      <footer className="sticky bottom-0 shrink-0 border-t border-border/80 bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
        <div className="mx-auto w-full max-w-2xl space-y-2">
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
