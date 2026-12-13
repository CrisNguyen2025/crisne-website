"use client";

import Link from "next/link";
import type { RelatedLessonDto } from "@/lib/provenance/relations";
import { NAV_FORWARD } from "@/lib/navigation/transition-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { LESSON_STATUS_LABEL } from "@/lib/roadmap/status";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { STATUS_ICON, STATUS_ICON_TONE } from "./LessonStatus";

const MAX_SKELETON_ROWS = 4;

const SKELETON_ROWS = [
  { titleWidth: "w-56", metaWidth: "w-28" },
  { titleWidth: "w-44", metaWidth: "w-24" },
  { titleWidth: "w-52", metaWidth: "w-32" },
  { titleWidth: "w-40", metaWidth: "w-20" },
] as const;

interface RelatedLessonsProps {
  relations: RelatedLessonDto[];
  isLoading?: boolean;
  /** Related lesson edge count from SSR; skips the loading skeleton for lessons without links. */
  expectedCount?: number;
}

export function RelatedLessons({
  relations,
  isLoading = false,
  expectedCount = 0,
}: RelatedLessonsProps) {
  const skeletonCount = Math.min(Math.max(0, expectedCount), MAX_SKELETON_ROWS);

  if (isLoading && relations.length === 0) {
    if (skeletonCount === 0) return null;

    return (
      <section
        aria-labelledby="related-lessons-heading"
        aria-busy="true"
        className="mt-10 border-t border-border pt-5"
      >
        <h2
          id="related-lessons-heading"
          className="text-sm font-semibold text-foreground"
        >
          Bài học liên quan
        </h2>
        <ul className="mt-3 space-y-1.5" aria-hidden="true">
          {SKELETON_ROWS.slice(0, skeletonCount).map((row, index) => (
            <li key={index} className="flex items-center gap-2 py-1">
              <Skeleton className={`h-5 ${row.titleWidth}`} />
              <Skeleton className={`h-4 ${row.metaWidth}`} />
            </li>
          ))}
        </ul>
      </section>
    );
  }

  if (relations.length === 0) return null;

  return (
    <section
      aria-labelledby="related-lessons-heading"
      className="mt-10 border-t border-border pt-5 motion-safe:animate-in motion-safe:fade-in duration-150"
    >
      <h2
        id="related-lessons-heading"
        className="text-sm font-semibold text-foreground"
      >
        Bài học liên quan
      </h2>
      <ul className="mt-3 space-y-1.5">
        {relations.map((rel) => {
          const PrereqStatusIcon =
            rel.relationType === "prerequisite" && rel.direction === "requires" && rel.lessonStatus
              ? STATUS_ICON[rel.lessonStatus]
              : null;
          return (
            <li
              key={`${rel.lessonId}:${rel.relationType}:${rel.direction ?? "peer"}`}
              className="flex flex-wrap items-baseline gap-x-2 py-1 text-sm"
            >
              {rel.relationType === "contradicts" && (
                <span className="rounded bg-[var(--status-learning-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--status-learning)]">
                  Cập nhật / Mâu thuẫn
                </span>
              )}
              {rel.relationType === "prerequisite" && rel.direction === "unlocks" && (
                <span className="rounded bg-[var(--status-known-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--status-known)]">
                  Mở khoá bài sau
                </span>
              )}
              {rel.relationType === "prerequisite" && rel.direction !== "unlocks" && (
                <span className="rounded bg-[var(--editorial-accent-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--editorial-accent)]">
                  Cần học trước
                </span>
              )}
              {PrereqStatusIcon && rel.lessonStatus && (
                <span
                  title={LESSON_STATUS_LABEL[rel.lessonStatus]}
                  className="inline-flex items-center self-center"
                >
                  <PrereqStatusIcon
                    className={cn("size-3.5 shrink-0", STATUS_ICON_TONE[rel.lessonStatus])}
                    aria-label={LESSON_STATUS_LABEL[rel.lessonStatus]}
                  />
                </span>
              )}
              <Link
                href={lessonPath(rel.roadmapSlug, rel.lessonSlug)}
                prefetch={true}
                transitionTypes={NAV_FORWARD}
                className="font-medium text-foreground transition-colors hover:text-[var(--editorial-accent)]"
              >
                {rel.title}
              </Link>
              <span className="text-xs text-muted-foreground">
                {rel.roadmapTitle}
                {rel.section ? ` · ${rel.section}` : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
