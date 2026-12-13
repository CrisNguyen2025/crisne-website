"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, Brain, Clock, Sparkles } from "lucide-react";
import type { OwnerActionSignalsDto } from "@/lib/roadmap/owner-signals";
import { triggerAbotPrompt } from "@/lib/roadmap/abot-trigger";
import { lessonPath } from "@/lib/roadmap/paths";
import { NEWS_PATH } from "@/lib/news/paths";
import { NAV_FORWARD } from "@/lib/navigation/transition-types";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface OwnerActionStripProps {
  signals: OwnerActionSignalsDto;
}

/**
 * Compact Owner-only daily action strip rendered on Home below overview cards.
 * Never rendered for Visitors or Publication pages.
 */
export function OwnerActionStrip({ signals }: OwnerActionStripProps) {
  const {
    dueReviewCount,
    dueReviewLessons,
    contradictsCount,
    contradicts,
    stagedNewsCount,
    pendingNewsCount,
    staleLearningCount,
  } = signals;

  const hasAnySignal =
    dueReviewCount > 0 ||
    contradictsCount > 0 ||
    stagedNewsCount > 0 ||
    pendingNewsCount > 0 ||
    staleLearningCount > 0;

  if (!hasAnySignal) return null;

  const firstDue = dueReviewLessons[0];
  const firstContradiction = contradicts[0];

  return (
    <section
      aria-label="Hành động hôm nay"
      data-testid="owner-action-strip"
      className="mt-3.5 sm:mt-4"
    >
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2.5 sm:px-4">
        <span className="mr-1 text-xs font-medium text-muted-foreground">
          Hôm nay:
        </span>

        {dueReviewCount > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="owner-action-quiz"
            onClick={() =>
              triggerAbotPrompt(
                firstDue ? `/quiz ${firstDue.title}` : "/quiz"
              )
            }
            className="h-8 cursor-pointer gap-1.5 rounded-full bg-background px-3 text-xs font-medium text-foreground"
          >
            <Brain
              className="size-3.5 shrink-0 text-[var(--editorial-accent)]"
              aria-hidden="true"
            />
            <span className="tabular-nums">Ôn hôm nay ({dueReviewCount})</span>
          </Button>
        )}

        {contradictsCount > 0 &&
          (firstContradiction ? (
            <Link
              href={lessonPath(
                firstContradiction.roadmapSlug,
                firstContradiction.lessonSlug
              )}
              prefetch={true}
              transitionTypes={NAV_FORWARD}
              data-testid="owner-action-contradicts"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "h-8 gap-1.5 rounded-full border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] px-3 text-xs font-medium text-foreground"
              )}
            >
              <AlertTriangle
                className="size-3.5 shrink-0 text-[var(--status-learning)]"
                aria-hidden="true"
              />
              <span className="tabular-nums">
                {contradictsCount} bài cần rà soát
              </span>
            </Link>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="owner-action-contradicts"
              onClick={() => triggerAbotPrompt("/digest")}
              className="h-8 cursor-pointer gap-1.5 rounded-full border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] px-3 text-xs font-medium text-foreground"
            >
              <AlertTriangle
                className="size-3.5 shrink-0 text-[var(--status-learning)]"
                aria-hidden="true"
              />
              <span className="tabular-nums">
                {contradictsCount} bài cần rà soát
              </span>
            </Button>
          ))}

        {stagedNewsCount > 0 ? (
          <Link
            href={`${NEWS_PATH}?view=staged`}
            prefetch={true}
            transitionTypes={NAV_FORWARD}
            data-testid="owner-action-staged-news"
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "h-8 gap-1.5 rounded-full bg-background px-3 text-xs font-medium text-foreground"
            )}
          >
            <Sparkles
              className="size-3.5 shrink-0 text-[var(--editorial-accent)]"
              aria-hidden="true"
            />
            <span className="tabular-nums">
              {stagedNewsCount} tin chờ IDE
            </span>
          </Link>
        ) : (
          pendingNewsCount > 0 && (
            <Link
              href={`${NEWS_PATH}?view=saved`}
              prefetch={true}
              transitionTypes={NAV_FORWARD}
              data-testid="owner-action-pending-news"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "h-8 gap-1.5 rounded-full bg-background px-3 text-xs font-medium text-foreground"
              )}
            >
              <Sparkles
                className="size-3.5 shrink-0 text-[var(--editorial-accent)]"
                aria-hidden="true"
              />
              <span className="tabular-nums">
                {pendingNewsCount} tin đã lưu
              </span>
            </Link>
          )
        )}

        {staleLearningCount > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="owner-action-stale"
            onClick={() => triggerAbotPrompt("/digest")}
            className="h-8 cursor-pointer gap-1.5 rounded-full bg-background px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {staleLearningCount} bài học dở
            </span>
          </Button>
        )}
      </div>
    </section>
  );
}
