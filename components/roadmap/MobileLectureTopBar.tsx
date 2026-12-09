"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, List } from "lucide-react";
import { NAV_BACK } from "@/lib/navigation/transition-types";
import { topicPath } from "@/lib/roadmap/paths";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const HIDE_START_Y = 72;
const SHOW_TITLE_Y = 80;
const HIDE_DELTA_Y = 8;
const REVEAL_DELTA_Y = -6;

interface MobileLectureTopBarProps {
  activeView: "summary" | "lesson";
  topicSlug: string;
  topicTitle: string;
  activeLessonTitle?: string;
  isSheetOpen: boolean;
  onOpenToc: () => void;
}

/** Unified mobile top bar for Topic & Lesson views with auto-hide and 2px reading progress. */
export function MobileLectureTopBar({
  activeView,
  topicSlug,
  topicTitle,
  activeLessonTitle,
  isSheetOpen,
  onOpenToc,
}: MobileLectureTopBarProps) {
  const [isHidden, setIsHidden] = useState(false);
  const [showCenterTitle, setShowCenterTitle] = useState(false);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const lastScrollYRef = useRef(0);

  const isLessonView = activeView === "lesson";
  const backHref = isLessonView ? topicPath(topicSlug) : "/";
  const backLabel = isLessonView ? topicTitle : "Topics";
  const centerTitle = isLessonView ? (activeLessonTitle ?? topicTitle) : topicTitle;

  useEffect(() => {
    let rafId = 0;
    lastScrollYRef.current = window.scrollY;

    const updateOnScroll = () => {
      rafId = 0;
      const y = Math.max(0, window.scrollY);
      const delta = y - lastScrollYRef.current;
      lastScrollYRef.current = y;

      if (y < 48 || delta < REVEAL_DELTA_Y) {
        setIsHidden(false);
      } else if (y > HIDE_START_Y && delta > HIDE_DELTA_Y) {
        setIsHidden(true);
      }

      setShowCenterTitle(y > SHOW_TITLE_Y);

      if (isLessonView && progressBarRef.current) {
        const scrollable =
          document.documentElement.scrollHeight - window.innerHeight;
        const progress =
          scrollable > 0 ? Math.min(1, Math.max(0, y / scrollable)) : 0;
        progressBarRef.current.style.transform = `scaleX(${progress})`;
      }
    };

    const schedule = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(updateOnScroll);
    };

    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [isLessonView]);

  const hidden = isHidden && !isSheetOpen;

  return (
    <>
      {isLessonView && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-40 h-0.5 bg-transparent lg:hidden"
        >
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left scale-x-0 bg-[var(--editorial-accent)] will-change-transform"
          />
        </div>
      )}

      <nav
        aria-label="Thanh điều hướng bài học"
        className={cn(
          "sticky top-0 z-30 flex h-12 w-full items-center gap-2 border-b border-border/75 bg-background/85 px-2.5 backdrop-blur-md transition-transform duration-200 ease-out motion-reduce:transition-none lg:hidden max-lg:[view-transition-name:lecture-mobile-top-bar]",
          hidden ? "-translate-y-full" : "translate-y-0"
        )}
      >
        <Link
          href={backHref}
          prefetch={true}
          transitionTypes={NAV_BACK}
          aria-label={isLessonView ? `Về ${topicTitle}` : "Về danh sách Topics"}
          className="inline-flex h-9 max-w-36 shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted/70 active:bg-muted"
        >
          <ChevronLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate">{backLabel}</span>
        </Link>

        <span
          aria-hidden={!showCenterTitle || undefined}
          className={cn(
            "min-w-0 flex-1 truncate text-center text-xs font-semibold tracking-tight text-foreground transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none",
            showCenterTitle
              ? "translate-y-0 opacity-100"
              : "pointer-events-none translate-y-1 opacity-0"
          )}
        >
          {centerTitle}
        </span>

        <div className="flex shrink-0 items-center justify-end">
          {isLessonView ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenToc}
              aria-label="Mở mục lục bài học"
              className="h-8 gap-1.5 rounded-full px-2.5 text-xs font-medium text-foreground hover:bg-muted/70 cursor-pointer"
            >
              <List className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>Mục lục</span>
            </Button>
          ) : (
            <span aria-hidden="true" className="w-8 shrink-0" />
          )}
        </div>
      </nav>
    </>
  );
}
