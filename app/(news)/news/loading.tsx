import Link from "next/link";
import { NewsLogo } from "@/components/news/NewsLogo";
import { NewsFeedListSkeleton, NewsReaderSkeleton } from "@/components/news/NewsSkeletons";
import { ENABLE_SEARCH_FEATURES } from "@/lib/search/feature-flag";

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

          <div className="ml-auto h-8 w-28 rounded-full border border-[var(--status-target-border)] bg-[var(--status-target-bg)] motion-safe:animate-pulse" />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          aria-hidden="true"
          className="flex w-15 shrink-0 flex-col items-center justify-between gap-2.5 border-r border-border/80 bg-background px-1.5 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:pt-3 sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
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
            {Array.from({ length: 5 }).map((_, idx) => (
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
          aria-label="Danh sách tin"
          className="flex w-full min-w-0 flex-1 flex-col border-r border-border/80 bg-card xl:w-120 xl:flex-none"
        >
          <div className="min-w-0 flex-1 overflow-hidden">
            <NewsFeedListSkeleton />
          </div>
        </section>

        <NewsReaderSkeleton />
      </div>
    </div>
  );
}
