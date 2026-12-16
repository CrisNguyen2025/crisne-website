"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  MoreHorizontal,
  Undo2,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  useDigestSwipe,
  type DigestSwipeDirection,
} from "@/hooks/use-digest-swipe";
import { cleanDigestLabel } from "@/lib/roadmap/digest-content";
import type {
  DigestPrompt,
  DigestReviewItem,
} from "@/lib/roadmap/digest-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { cn } from "@/lib/utils";

type CardEnterDirection = "left" | "right" | "none";

interface DigestSessionViewProps {
  card: DigestReviewItem;
  index: number;
  total: number;
  revealed: boolean;
  canUndo: boolean;
  hasSeenSwipeHint: boolean;
  isSheetOpen: boolean;
  resumeNotice: string | null;
  enterDirection?: CardEnterDirection;
  onDismissNotice: () => void;
  onReveal: () => void;
  onAdvance: () => void;
  onDefer: () => void;
  onUndo: () => void;
  onFinish: () => void;
  onOpenMenu: () => void;
  onSwipe: (direction: DigestSwipeDirection) => void;
}

function getEnterInitial(
  direction: CardEnterDirection,
  shouldReduceMotion: boolean | null
) {
  if (shouldReduceMotion || direction === "none") return false;
  return {
    opacity: 0,
    x: direction === "right" ? 28 : -28,
    scale: 0.985,
  };
}

function getProgressBarClass(
  i: number,
  index: number,
  revealed: boolean
): string {
  if (i < index || (i === index && revealed)) return "bg-primary";
  if (i === index) return "bg-primary/25";
  return "bg-border";
}

function renderExcerptBlocks(
  cardId: string,
  paragraphs: string[]
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let bullets: string[] = [];

  const flushBullets = (keyIndex: number) => {
    if (bullets.length === 0) return;
    nodes.push(
      <ul
        key={`${cardId}-ul-${keyIndex}`}
        className="list-disc space-y-1.5 pl-5"
      >
        {bullets.map((bullet, bIndex) => (
          <li key={`${cardId}-li-${keyIndex}-${bIndex}`}>{bullet}</li>
        ))}
      </ul>
    );
    bullets = [];
  };

  paragraphs.forEach((paragraph, pIndex) => {
    if (paragraph.startsWith("• ")) {
      bullets.push(paragraph.slice(2));
      return;
    }
    flushBullets(pIndex);
    nodes.push(<p key={`${cardId}-p-${pIndex}`}>{paragraph}</p>);
  });
  flushBullets(paragraphs.length);
  return nodes;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"]')
  );
}

function isInteractiveActivateTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('button, a[href], [role="button"]'));
}

function handleSessionKeyDown(
  event: KeyboardEvent,
  actions: {
    revealed: boolean;
    canUndo: boolean;
    onReveal: () => void;
    onAdvance: () => void;
    onDefer: () => void;
    onUndo: () => void;
  }
) {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey)
    return;
  if (isEditableTarget(event.target)) return;

  const key = event.key;
  if (
    (key === " " || key === "Enter") &&
    isInteractiveActivateTarget(event.target)
  ) {
    return;
  }

  if (key === " " || key === "Enter" || key === "ArrowRight") {
    event.preventDefault();
    if (actions.revealed) actions.onAdvance();
    else actions.onReveal();
    return;
  }

  if (key === "ArrowLeft") {
    event.preventDefault();
    actions.onDefer();
    return;
  }

  if ((key === "z" || key === "Z") && actions.canUndo) {
    event.preventDefault();
    actions.onUndo();
  }
}

function SessionHeader({
  title,
  contextLine,
  isIntroPrompt,
  headingRef,
  index,
  total,
  revealed,
  canUndo,
  onUndo,
  onFinish,
}: {
  title: string;
  contextLine: string;
  isIntroPrompt: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  index: number;
  total: number;
  revealed: boolean;
  canUndo: boolean;
  onUndo: () => void;
  onFinish: () => void;
}) {
  return (
    <header className="shrink-0 border-b border-border/80 bg-card px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 sm:px-6">
      <div className="mx-auto w-full max-w-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {isIntroPrompt ? (
              <p className="truncate text-xs font-medium text-muted-foreground">
                {contextLine}
              </p>
            ) : (
              <>
                <h1
                  ref={headingRef}
                  tabIndex={-1}
                  className="truncate text-base font-semibold tracking-tight text-foreground outline-none"
                >
                  {title}
                </h1>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {contextLine}
                </p>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className="mr-1 text-xs font-medium tabular-nums text-muted-foreground">
              {`Bài ${index + 1}/${total}`}
            </span>
            {canUndo ? (
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Hoàn tác"
                onClick={onUndo}
                data-testid="digest-undo-btn"
                className="size-9 rounded-xl cursor-pointer"
              >
                <Undo2 className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <span className="size-9 shrink-0" aria-hidden="true" />
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Dừng phiên"
              onClick={onFinish}
              className="size-9 rounded-xl cursor-pointer"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="mt-2.5 flex gap-1.5" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <div
              key={`step-${i}`}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors duration-200",
                getProgressBarClass(i, index, revealed)
              )}
            />
          ))}
        </div>
      </div>
    </header>
  );
}

function SessionCard({
  card,
  prompt,
  isIntroPrompt,
  revealed,
  sourceHref,
  hasSeenSwipeHint,
  enterDirection,
  shouldReduceMotion,
  headingRef,
  excerptRef,
}: {
  card: DigestReviewItem;
  prompt: DigestPrompt | null;
  isIntroPrompt: boolean;
  revealed: boolean;
  sourceHref: string;
  hasSeenSwipeHint: boolean;
  enterDirection: CardEnterDirection;
  shouldReduceMotion: boolean | null;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  excerptRef: React.RefObject<HTMLElement | null>;
}) {
  return (
    <motion.div
      key={card.id}
      initial={getEnterInitial(enterDirection, shouldReduceMotion)}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      transition={{
        duration: shouldReduceMotion ? 0 : 0.2,
        ease: [0.22, 1, 0.36, 1],
      }}
    >
      <article
        className={cn(
          "editorial-paper rounded-2xl border border-border bg-card p-5 sm:p-7",
          !revealed && "cursor-pointer select-none"
        )}
      >
        <p className="text-xs font-medium text-muted-foreground">
          Bạn còn nhớ gì về
        </p>
        {isIntroPrompt ? (
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="mt-2 font-display text-xl font-semibold leading-snug tracking-tight text-foreground outline-none sm:text-2xl"
          >
            {prompt?.promptTopic ?? card.title}
          </h1>
        ) : (
          <p className="mt-2 font-display text-xl font-semibold leading-snug tracking-tight text-foreground sm:text-2xl">
            {`${prompt?.promptTopic ?? card.title}?`}
          </p>
        )}

        {!revealed && (
          <p className="mt-4 text-xs text-muted-foreground">
            Chạm vào thẻ để mở đoạn gốc · Vuốt trái để sau
          </p>
        )}

        {revealed && prompt && (
          <motion.section
            ref={excerptRef}
            tabIndex={-1}
            aria-label="Đoạn gốc"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: shouldReduceMotion ? 0 : 0.18,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="mt-5 border-t border-border/80 pt-5 outline-none"
          >
            <div
              data-no-mouse-swipe
              className="space-y-3 text-base leading-relaxed text-foreground select-text"
            >
              {renderExcerptBlocks(card.id, prompt.excerptParagraphs)}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-3">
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
          </motion.section>
        )}
      </article>
    </motion.div>
  );
}

function SessionFooter({
  revealed,
  primaryButtonLabel,
  lessonHref,
  onDefer,
  onPrimaryAction,
  onOpenMenu,
}: {
  revealed: boolean;
  primaryButtonLabel: string;
  lessonHref: string;
  onDefer: () => void;
  onPrimaryAction: () => void;
  onOpenMenu: () => void;
}) {
  return (
    <footer className="shrink-0 border-t border-border/80 bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
      <div className="mx-auto w-full max-w-2xl space-y-2">
        <div className="flex items-center gap-2 sm:justify-center">
          <Button
            type="button"
            variant="outline"
            onClick={onDefer}
            data-testid="digest-defer-btn"
            className="min-h-11 shrink-0 rounded-xl px-4 text-sm font-medium cursor-pointer"
          >
            Để sau
          </Button>

          <Button
            type="button"
            onClick={onPrimaryAction}
            data-testid="digest-primary-btn"
            className="min-h-11 flex-1 rounded-xl text-sm font-semibold cursor-pointer sm:flex-none sm:min-w-52 sm:px-6"
          >
            {primaryButtonLabel}
          </Button>

          {revealed ? (
            <Link
              href={lessonHref}
              aria-label="Làm Quiz"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "min-h-11 shrink-0 gap-1.5 rounded-xl px-3.5 text-sm font-medium"
              )}
            >
              <ClipboardCheck className="size-4 shrink-0" aria-hidden="true" />
              <span>Quiz</span>
            </Link>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={onOpenMenu}
              aria-label="Tuỳ chọn phiên"
              className="size-11 shrink-0 rounded-xl cursor-pointer"
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>

        <p className="hidden text-center text-xs text-muted-foreground sm:block">
          <kbd className="font-mono">Space</kbd> lật ·{" "}
          <kbd className="font-mono">←</kbd> để sau ·{" "}
          <kbd className="font-mono">→</kbd> tiếp ·{" "}
          <kbd className="font-mono">Z</kbd> hoàn tác
        </p>
      </div>
    </footer>
  );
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
  enterDirection = "none",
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
  const shouldReduceMotion = useReducedMotion();

  useDigestSwipe({
    stageRef,
    contentRef,
    enabled: !isSheetOpen,
    onSwipe,
    onTap: revealed ? undefined : onReveal,
    shouldExit: (direction) => direction === "left" || revealed,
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

  useEffect(() => {
    if (isSheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) =>
      handleSessionKeyDown(event, {
        revealed,
        canUndo,
        onReveal,
        onAdvance,
        onDefer,
        onUndo,
      });
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [canUndo, isSheetOpen, onAdvance, onDefer, onReveal, onUndo, revealed]);

  const prompt = card.prompt;
  const lessonHref = lessonPath(card.roadmapSlug, card.slug);
  const sourceHref = prompt?.anchor
    ? `${lessonHref}#${prompt.anchor}`
    : lessonHref;
  const isLast = index + 1 >= total;
  const cleanSection = card.section ? cleanDigestLabel(card.section) : "";
  const contextLine = cleanSection
    ? `${card.roadmapTitle} · ${cleanSection}`
    : card.roadmapTitle;
  const isIntroPrompt = !prompt || prompt.kind === "intro";
  let rightSwipeLabel = "Xem đoạn gốc";
  let primaryButtonLabel = "Xem đoạn gốc";
  if (revealed) {
    rightSwipeLabel = isLast ? "Hoàn tất" : "Bài tiếp";
    primaryButtonLabel = isLast ? "Hoàn tất lượt" : "Bài tiếp";
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      <SessionHeader
        title={card.title}
        contextLine={contextLine}
        isIntroPrompt={isIntroPrompt}
        headingRef={headingRef}
        index={index}
        total={total}
        revealed={revealed}
        canUndo={canUndo}
        onUndo={onUndo}
        onFinish={onFinish}
      />

      <main
        ref={stageRef}
        id="main-content"
        data-testid="digest-swipe-stage"
        data-swipe-direction=""
        data-swipe-ready="false"
        className="group relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-muted/40 px-4 py-6 [touch-action:pan-y_pinch-zoom] sm:px-6"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-3 z-10 mx-auto flex max-w-2xl items-center justify-between gap-2"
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
            className="mx-auto mb-4 flex w-full max-w-xl items-center justify-between gap-3 rounded-xl border border-border bg-secondary/70 px-3.5 py-2.5 text-xs text-foreground"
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

        <div className="mx-auto my-auto w-full max-w-xl">
          <div ref={contentRef} className="will-change-transform">
            <SessionCard
              card={card}
              prompt={prompt}
              isIntroPrompt={isIntroPrompt}
              revealed={revealed}
              sourceHref={sourceHref}
              hasSeenSwipeHint={hasSeenSwipeHint}
              enterDirection={enterDirection}
              shouldReduceMotion={shouldReduceMotion}
              headingRef={headingRef}
              excerptRef={excerptRef}
            />
          </div>
        </div>
      </main>

      <SessionFooter
        revealed={revealed}
        primaryButtonLabel={primaryButtonLabel}
        lessonHref={lessonHref}
        onDefer={onDefer}
        onPrimaryAction={revealed ? onAdvance : onReveal}
        onOpenMenu={onOpenMenu}
      />
    </div>
  );
}
