"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsItemDto } from "@/lib/news/schemas";
import { formatFriendlyTime } from "@/lib/roadmap/date-utils";
import { lessonPath } from "@/lib/roadmap/paths";
import { PlatformIcon, formatNewsTitle, shouldIgnoreCardSurfaceClick } from "./NewsCard";
import { toSafeHttpHref } from "./NewsReaderPanel";

interface NewsCompactCardProps {
  item: NewsItemDto;
  isSelected?: boolean;
  related?: NewsItemDto[];
  onRestore?: (item: NewsItemDto) => void;
  onSelect: (item: NewsItemDto) => void;
  onOpenExternal?: (item: NewsItemDto) => void;
}

const MAX_COMPACT_TAGS = 3;

/** Dense card for `Lưu trữ (savedArchived)`: title, source/date + link, 2-3 line compact summary, and linked Lesson or tags. */
export const NewsCompactCard = React.memo(function NewsCompactCard({
  item,
  isSelected = false,
  related,
  onRestore,
  onSelect,
  onOpenExternal,
}: NewsCompactCardProps) {
  const safeHref = toSafeHttpHref(item.canonicalUrl);
  const summary = item.compactSummary?.trim() || item.tldr?.trim() || "";
  const primaryLesson = item.linkedLessons?.[0];
  const extraLessonCount = Math.max(0, (item.linkedLessons?.length ?? 0) - 1);
  const visibleTags = item.tags.slice(0, MAX_COMPACT_TAGS);

  return (
    <article
      data-news-card-id={item.id}
      onClick={(e) => {
        if (shouldIgnoreCardSurfaceClick(e)) return;
        onSelect(item);
      }}
      className="group relative cursor-pointer rounded-2xl border border-border bg-card px-4 py-3.5 shadow-2xs [contain:layout_style] [content-visibility:auto] [contain-intrinsic-size:auto_6.5rem] transition-[border-color,background-color,transform] duration-150 ease-out hover:border-foreground/20 hover:bg-secondary/30 active:scale-[0.99] sm:py-3"
    >
      <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex min-w-0 items-center gap-1.5">
          <PlatformIcon platform={item.platform} />
          <span className="truncate">
            {item.domain}
            {item.author ? ` · ${item.author}` : ""}
          </span>
          <span className="shrink-0">
            · {formatFriendlyTime(item.archivedAt ?? item.createdAt)}
          </span>
        </div>

        {item.pinned && <span>Đã ghim</span>}
        {onRestore && (
          <Button
            variant="ghost"
            size="xs"
            className="relative z-10"
            onClick={(e) => {
              e.stopPropagation();
              onRestore(item);
            }}
          >
            Đưa lại Đã lưu
          </Button>
        )}
        {safeHref && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Mở nguồn gốc"
            title="Mở nguồn gốc"
            onClick={(e) => {
              e.stopPropagation();
              onOpenExternal?.(item);
            }}
            className="relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-['']"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        )}
      </div>

      <h2 className="mt-1 min-w-0">
        <Button
          type="button"
          variant="link"
          onClick={() => onSelect(item)}
          aria-current={isSelected ? "true" : undefined}
          className="static h-auto w-full min-w-0 justify-start whitespace-normal rounded-none border-0 p-0 text-left touch-manipulation decoration-1 underline-offset-4 transition-colors duration-150 hover:no-underline group-hover:underline active:translate-none focus-visible:border-transparent focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring cursor-pointer after:absolute after:inset-0 after:content-[''] pointer-coarse:after:inset-0"
        >
          <span className="line-clamp-2 w-full font-sans text-base font-semibold leading-snug text-foreground [overflow-wrap:anywhere] sm:text-[15px]">
            {formatNewsTitle(item)}
          </span>
        </Button>
      </h2>

      {summary && (
        <p className="mt-1 line-clamp-3 [overflow-wrap:anywhere] text-sm leading-relaxed text-muted-foreground sm:line-clamp-2 sm:text-[13px] sm:leading-snug">
          {summary}
        </p>
      )}

      {(primaryLesson || visibleTags.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {primaryLesson ? (
            <Link
              href={lessonPath(primaryLesson.roadmapSlug, primaryLesson.lessonSlug)}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--editorial-accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--editorial-accent)] transition-opacity hover:opacity-85"
            >
              <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Lesson: {primaryLesson.title}</span>
              {extraLessonCount > 0 && (
                <span className="shrink-0 tabular-nums opacity-80">+{extraLessonCount}</span>
              )}
            </Link>
          ) : (
            <>
              {visibleTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-muted px-2 py-0.5 text-xs leading-none text-muted-foreground"
                >
                  #{tag}
                </span>
              ))}
              <span className="text-xs text-muted-foreground">· Tham khảo</span>
            </>
          )}
        </div>
      )}
      {related && (
        <details
          className="relative z-10 mt-2 text-xs"
          onClick={(event) => event.stopPropagation()}
        >
          <summary className="cursor-pointer">
            Cùng sự kiện trong danh sách ({related.length})
          </summary>
          {related.map((it) => (
            <Button
              key={it.id}
              size="xs"
              variant="link"
              className="block max-w-full truncate"
              onClick={() => onSelect(it)}
            >
              {it.title}
            </Button>
          ))}
        </details>
      )}
    </article>
  );
});
