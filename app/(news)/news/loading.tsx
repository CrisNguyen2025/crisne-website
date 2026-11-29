import Link from "next/link";
import { NewsLogo } from "@/components/news/NewsLogo";
import { ENABLE_SEARCH_FEATURES } from "@/lib/search/feature-flag";

const SKELETON_ROW_SHAPES = [
  { meta: "w-36", title1: "w-11/12", title2: "w-2/3" },
  { meta: "w-28", title1: "w-4/5", title2: null },
  { meta: "w-40", title1: "w-full", title2: "w-3/5" },
  { meta: "w-32", title1: "w-10/12", title2: null },
  { meta: "w-36", title1: "w-5/6", title2: "w-1/2" },
  { meta: "w-24", title1: "w-3/4", title2: null },
];

export default function NewsLoading() {
  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-x-hidden">
      <header className="shrink-0 border-b border-border/80 bg-background">
        <div className="flex h-12 items-center gap-2.5 px-4 sm:h-13 sm:px-5">
          <Link
            href="/"
            aria-label="Về Crisne"
            className="inline-flex shrink-0 touch-manipulation items-center rounded-lg py-0.5"
          >
            <NewsLogo />
          </Link>

          {ENABLE_SEARCH_FEATURES && (
            <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-xl border border-border/80 bg-card px-2.5 sm:h-9 sm:max-w-sm">
              <div className="h-3.5 min-w-0 flex-1 rounded bg-muted/65 motion-safe:animate-pulse" />
            </div>
          )}

          <div className="ml-auto h-7 w-28 rounded-full border border-[var(--status-target-border)] bg-[var(--status-target-bg)] motion-safe:animate-pulse" />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          aria-hidden="true"
          className="flex w-14 shrink-0 flex-col items-center justify-between gap-2.5 border-r border-border/80 bg-background px-1.5 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:w-15 sm:pt-3 sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <div className="flex w-full flex-col items-center gap-1 rounded-full border border-border/80 bg-card p-1 shadow-2xs">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className={`w-full rounded-full motion-safe:animate-pulse ${
                  idx === 2 ? "h-11 bg-muted/65" : "size-9"
                } ${idx === 0 ? "bg-muted/85" : "bg-muted/60"}`}
              />
            ))}
          </div>

          <div className="flex w-full flex-col items-center gap-1 rounded-full border border-border/80 bg-card p-1 shadow-2xs">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className={`flex h-12 w-full flex-col items-center justify-center gap-1.5 rounded-full px-1 py-2 ${
                  idx === 0
                    ? "bg-[var(--status-target-bg)] ring-1 ring-[var(--status-target-border)]"
                    : ""
                }`}
              >
                <div className="size-4 rounded bg-muted/70 motion-safe:animate-pulse" />
                <div className="h-2.5 w-5 rounded bg-muted/55 motion-safe:animate-pulse" />
              </div>
            ))}
          </div>
        </aside>

        <section
          aria-label="Đang tải danh sách tin"
          className="flex w-full min-w-0 flex-1 flex-col border-r border-border/80 bg-card xl:w-120 xl:flex-none"
        >
          <div className="min-w-0 flex-1 overflow-hidden">
            {SKELETON_ROW_SHAPES.map((row, idx) => (
              <div key={idx} className="space-y-2 border-b border-border/70 px-3.5 py-3.5 sm:px-5 sm:py-4">
                <div className={`h-2.5 ${row.meta} rounded bg-muted/70 motion-safe:animate-pulse`} />
                <div className="space-y-1.5">
                  <div className={`h-4 ${row.title1} rounded bg-muted/85 motion-safe:animate-pulse`} />
                  {row.title2 && (
                    <div className={`h-4 ${row.title2} rounded bg-muted/65 motion-safe:animate-pulse`} />
                  )}
                </div>
                <div className="hidden h-3 w-11/12 rounded bg-muted/50 motion-safe:animate-pulse sm:block" />
              </div>
            ))}
          </div>
        </section>

        <div
          role="status"
          aria-label="Đang tải bài"
          className="hidden min-h-0 min-w-0 flex-1 flex-col bg-card xl:flex"
        >
          <div className="min-h-0 flex-1 overflow-hidden">
            <div className="mx-auto max-w-180 px-8 py-8">
              <div className="h-3 w-48 rounded bg-muted/70 motion-safe:animate-pulse" />
              <div className="mt-4 h-7 w-4/5 rounded bg-muted/85 motion-safe:animate-pulse" />
              <div className="mt-2 h-7 w-1/2 rounded bg-muted/70 motion-safe:animate-pulse" />
              <div className="mt-5 flex gap-2 border-b border-border pb-4">
                <div className="h-8 w-28 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
                <div className="h-8 w-32 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
                <div className="h-8 w-16 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
              </div>
              <div className="mt-6 space-y-2.5 border-l-2 border-border pl-4">
                <div className="h-3 w-12 rounded bg-muted/60 motion-safe:animate-pulse" />
                <div className="h-3.5 w-full rounded bg-muted/70 motion-safe:animate-pulse" />
                <div className="h-3.5 w-11/12 rounded bg-muted/70 motion-safe:animate-pulse" />
                <div className="h-3.5 w-2/3 rounded bg-muted/60 motion-safe:animate-pulse" />
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 border-t border-border px-8 py-3">
            <div className="h-9 w-24 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
            <div className="h-9 w-24 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
          </div>
        </div>
      </div>
    </div>
  );
}
