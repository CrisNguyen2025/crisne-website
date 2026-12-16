"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  MoreHorizontal,
  Undo2,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { useDigestSwipe, type DigestSwipeDirection } from "@/hooks/use-digest-swipe";
import type { DigestReviewItem } from "@/lib/roadmap/digest-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { cn } from "@/lib/utils";

interface DigestSessionViewProps {
  card: DigestReviewItem;
  index: number;
  total: number;
  revealed: boolean;
  canUndo: boolean;
  hasSeenSwipeHint: boolean;
  isSheetOpen: boolean;
  resumeNotice: string | null;
  onDismissNotice: () => void;
  onReveal: () => void;
  onAdvance: () => void;
  onDefer: () => void;
  onUndo: () => void;
  onFinish: () => void;
  onOpenMenu: () => void;
  onSwipe: (direction: DigestSwipeDirection) => void;
}

export function DigestSessionView({
  card,
  index,
  total,
  revealed,
  canUndo,
  hasSeenSwipeHint,
  isSheetOpen,
  resumeNotice,
  onDismissNotice,
  onReveal,
  onAdvance,
  onDefer,
  onUndo,
  onFinish,
  onOpenMenu,
  onSwipe,
}: DigestSessionViewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const excerptRef = useRef<HTMLElement>(null);
  const prevCardIdRef = useRef<string | null>(null);
  const prevRevealedRef = useRef(revealed);

  useDigestSwipe({
    stageRef,
    contentRef,
    enabled: !isSheetOpen,
    onSwipe,
  });

  useEffect(() => {
    const isNewCard = prevCardIdRef.current !== card.id;
    prevCardIdRef.current = card.id;
    if (isNewCard) {
      prevRevealedRef.current = revealed;
      headingRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!prevRevealedRef.current && revealed) {
      excerptRef.current?.focus({ preventScroll: true });
    }
    prevRevealedRef.current = revealed;
  }, [card.id, revealed]);

  const prompt = card.prompt;
  const lessonHref = lessonPath(card.roadmapSlug, card.slug);
  const sourceHref = prompt?.anchor ? `${lessonHref}#${prompt.anchor}` : lessonHref;
  const isLast = index + 1 >= total;
  let rightSwipeLabel = "Xem đoạn gốc";
  let primaryButtonLabel = "Xem đoạn gốc";
  if (revealed) {
    rightSwipeLabel = isLast ? "Hoàn tất" : "Bài tiếp";
    primaryButtonLabel = isLast ? "Hoàn tất lượt" : "Bài tiếp";
  }

  return (
    <div className="mx-auto flex h-dvh w-full max-w-180 flex-col overflow-hidden bg-background text-foreground">
      <header className="shrink-0 border-b border-border/80 bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="min-w-0 flex-1 text-lg font-semibold leading-snug tracking-tight text-foreground outline-none"
          >
            {card.title}
          </h1>
          <span className="shrink-0 pt-0.5 text-sm font-medium tabular-nums text-muted-foreground">
            {`Bài ${index + 1}/${total}`}
          </span>
        </div>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {card.section ? `${card.roadmapTitle} · ${card.section}` : card.roadmapTitle}
        </p>
      </header>

      <main
        ref={stageRef}
        id="main-content"
        data-testid="digest-swipe-stage"
        data-swipe-direction=""
        data-swipe-ready="false"
        className="group relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 [touch-action:pan-y_pinch-zoom] sm:px-6"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none sticky top-2 z-10 flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground opacity-0 shadow-xs transition-opacity group-data-[swipe-direction=left]:opacity-75 group-data-[swipe-direction=left]:group-data-[swipe-ready=true]:border-foreground group-data-[swipe-direction=left]:group-data-[swipe-ready=true]:text-foreground group-data-[swipe-direction=left]:group-data-[swipe-ready=true]:opacity-100">
            <ArrowLeft className="size-3.5" />
            <span>Để sau</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-[var(--editorial-accent)] opacity-0 shadow-xs transition-opacity group-data-[swipe-direction=right]:opacity-75 group-data-[swipe-direction=right]:group-data-[swipe-ready=true]:border-[var(--editorial-accent)] group-data-[swipe-direction=right]:group-data-[swipe-ready=true]:opacity-100">
            <span>{rightSwipeLabel}</span>
            <ArrowRight className="size-3.5" />
          </span>
        </div>

        {resumeNotice && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/70 px-3.5 py-2.5 text-xs text-foreground"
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

        <div ref={contentRef} className="space-y-5 will-change-transform">
          <div className="rounded-2xl border border-border bg-card p-5">
            <p className="text-sm text-muted-foreground">Bạn còn nhớ gì về</p>
            <p className="mt-1.5 font-display text-xl font-semibold leading-snug text-foreground">
              {`“${prompt?.promptTopic ?? card.title}”?`}
            </p>
          </div>

          {revealed && prompt && (
            <section
              ref={excerptRef}
              tabIndex={-1}
              aria-label="Đoạn gốc"
              className="rounded-2xl border border-border bg-card p-5 outline-none"
            >
              <div className="space-y-3 text-base leading-relaxed text-foreground select-text">
                {prompt.excerptParagraphs.map((paragraph, pIndex) => (
                  <p key={`${card.id}-p-${pIndex}`}>{paragraph}</p>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-3">
                <Link
                  href={sourceHref}
                  className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[var(--editorial-accent)] hover:underline"
                >
                  <BookOpen className="size-4 shrink-0" aria-hidden="true" />
                  <span>Đọc trong Lesson Reader</span>
                </Link>
                {!hasSeenSwipeHint && (
                  <span className="text-xs text-muted-foreground">
                    ← Để sau · Tiếp →
                  </span>
                )}
              </div>
            </section>
          )}
        </div>
      </main>

      <footer className="shrink-0 border-t border-border/80 bg-card px-4 pt-3 pb-[calc(4.75rem+env(safe-area-inset-bottom))] sm:px-6 lg:pb-4">
        <div className="space-y-2">
          {canUndo && (
            <Button
              type="button"
              variant="ghost"
              onClick={onUndo}
              data-testid="digest-undo-btn"
              className="min-h-11 w-full gap-1.5 rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
              <span>Hoàn tác</span>
            </Button>
          )}

          <Button
            type="button"
            onClick={revealed ? onAdvance : onReveal}
            data-testid="digest-primary-btn"
            className="min-h-11 w-full rounded-xl text-sm font-semibold cursor-pointer"
          >
            {primaryButtonLabel}
          </Button>

          <div className="grid grid-cols-3 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onDefer}
              data-testid="digest-defer-btn"
              className="min-h-11 rounded-xl px-2 text-xs font-medium cursor-pointer"
            >
              Để sau
            </Button>

            {revealed ? (
              <Link
                href={lessonHref}
                className={cn(
                  buttonVariants({ variant: "outline" }),
                  "min-h-11 gap-1.5 rounded-xl px-2 text-xs font-medium"
                )}
              >
                <ClipboardCheck className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Làm Quiz</span>
              </Link>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={onOpenMenu}
                aria-label="Tuỳ chọn phiên"
                className="min-h-11 rounded-xl px-2 cursor-pointer"
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </Button>
            )}

            {revealed ? (
              <Button
                type="button"
                variant="outline"
                onClick={onOpenMenu}
                aria-label="Tuỳ chọn phiên"
                className="min-h-11 rounded-xl px-2 cursor-pointer"
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                onClick={onFinish}
                className="min-h-11 rounded-xl px-2 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Dừng
              </Button>
            )}
          </div>

          <p className="text-center text-xs text-muted-foreground">
            Ôn nhẩm · không đổi lịch ôn
          </p>
        </div>
      </footer>
    </div>
  );
}
