import type { ReactNode } from "react";

const SIDEBAR_GROUPS = [
  { items: ["w-4/5", "w-11/12", "w-3/4"] },
  { items: ["w-10/12", "w-3/5", "w-5/6", "w-2/3"] },
];

const TOPIC_SECTION_ITEMS = ["w-3/4", "w-11/12", "w-2/3", "w-4/5"];

const PULSE = "rounded bg-muted motion-safe:animate-pulse";

function LectureShellSkeletonFrame({
  ariaLabel,
  children,
}: {
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-label={ariaLabel} className="flex min-h-dvh w-full flex-col">
      <header className="sticky top-0 z-30 hidden h-14 w-full border-b border-border bg-background lg:block lg:[view-transition-name:lecture-top-header]">
        <div className="mx-auto flex h-full w-full items-center gap-3 px-8">
          <div className="flex shrink-0 items-center gap-2">
            <div className={`size-6 rounded-md ${PULSE}`} />
            <div className={`h-4 w-14 ${PULSE}`} />
          </div>
          <span aria-hidden="true" className="h-5 w-px shrink-0 bg-border" />
          <div className={`h-4 w-36 ${PULSE}`} />
          <div className="mx-auto hidden h-9 w-full max-w-sm rounded-lg border border-border bg-card sm:block" />
          <div className="flex shrink-0 items-center gap-1.5">
            <div className={`h-8 w-16 rounded-lg ${PULSE}`} />
            <div className={`h-8 w-16 rounded-lg ${PULSE}`} />
          </div>
        </div>
      </header>

      <div className="w-full flex-1 overflow-x-clip">
        <div className="flex min-h-dvh w-full lg:min-h-[calc(100dvh-3.5rem)]">
          <aside
            aria-hidden="true"
            className="hidden lg:flex lg:w-66 shrink-0 sticky top-14 h-[calc(100dvh-3.5rem)] flex-col border-r border-border bg-[var(--editorial-sidebar)] lg:[view-transition-name:lecture-left-sidebar]"
          >
            <div className="flex-1 overflow-hidden px-3 py-6">
              <div className="roadmap-skeleton-delayed space-y-3">
                <div className={`mx-2 h-3.5 w-24 ${PULSE}`} />
                {SIDEBAR_GROUPS.map((group, groupIdx) => (
                  <div key={groupIdx} className="space-y-1.5 pt-2">
                    <div className="flex items-center gap-1.5 px-2 py-1.5">
                      <div className={`size-3.5 shrink-0 ${PULSE}`} />
                      <div className={`h-4 w-32 ${PULSE}`} />
                      <div className={`ml-auto h-3.5 w-5 ${PULSE}`} />
                    </div>
                    <div className="space-y-1 pl-3">
                      {group.items.map((widthClass, itemIdx) => (
                        <div key={itemIdx} className="flex min-h-8 items-center gap-2 px-2 py-1.5">
                          <div className={`size-3.5 shrink-0 rounded-full ${PULSE}`} />
                          <div className={`h-3.5 ${widthClass} ${PULSE}`} />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>

          <div className="relative flex min-w-0 flex-1 flex-col">
            <main className="flex w-full flex-1 justify-center gap-10 px-4 pt-6 pb-24 sm:px-6 lg:px-10 lg:pt-8 lg:pb-20">
              <div className="roadmap-skeleton-delayed min-w-0 w-full max-w-180">{children}</div>
            </main>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TopicPageSkeleton() {
  return (
    <LectureShellSkeletonFrame ariaLabel="Đang tải topic">
      <header>
        <div className="mb-3 hidden items-center gap-1.5 lg:flex">
          <div className={`h-3.5 w-14 ${PULSE}`} />
        </div>
        <div className={`h-8 w-3/4 sm:h-11 lg:h-12 ${PULSE}`} />
        <div className={`mt-3 h-5 w-11/12 ${PULSE}`} />
        <div className={`mt-4 h-3.5 w-40 ${PULSE}`} />
      </header>

      <div className="mt-8 space-y-8">
        <section>
          <div className="flex items-center justify-between border-t border-border pt-6">
            <div className={`h-7 w-40 ${PULSE}`} />
            <div className={`h-8 w-16 rounded-lg ${PULSE}`} />
          </div>

          <div className="mt-5 space-y-6">
            {[0, 1].map((secIdx) => (
              <div key={secIdx}>
                <div className="flex min-h-10 items-center gap-2 border-b border-border/80 pb-1">
                  <div className={`size-4 shrink-0 ${PULSE}`} />
                  <div className={`h-5 w-44 ${PULSE}`} />
                  <div className={`h-3.5 w-8 ${PULSE}`} />
                </div>
                <ul className="divide-y divide-border/50 pt-1">
                  {TOPIC_SECTION_ITEMS.map((widthClass, idx) => (
                    <li key={idx} className="flex min-h-11 items-center gap-3 px-1.5 py-2.5">
                      <span className={`size-4 shrink-0 rounded-full ${PULSE}`} />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className={`h-4 ${widthClass} ${PULSE}`} />
                        <div className={`hidden h-3 w-3/5 sm:block ${PULSE}`} />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>
    </LectureShellSkeletonFrame>
  );
}

export function LessonPageSkeleton() {
  return (
    <LectureShellSkeletonFrame ariaLabel="Đang tải bài học">
      <header>
        <div className="mb-3 flex items-center gap-1.5">
          <div className={`h-3.5 w-24 ${PULSE}`} />
          <div className={`size-3.5 ${PULSE}`} />
          <div className={`h-3.5 w-32 ${PULSE}`} />
        </div>
        <div className="space-y-2">
          <div className={`h-8 w-11/12 sm:h-10 ${PULSE}`} />
          <div className={`h-8 w-2/3 sm:h-10 ${PULSE}`} />
        </div>
        <div className={`mt-3 h-5 w-5/6 ${PULSE}`} />
        <div className="mt-5 flex items-center justify-between border-b border-border pb-4">
          <div className={`h-7 w-24 rounded-md ${PULSE}`} />
          <div className={`h-3.5 w-36 ${PULSE}`} />
        </div>
      </header>

      <div className="mt-7 space-y-6">
        <div className="space-y-2.5">
          <div className={`h-4 w-full ${PULSE}`} />
          <div className={`h-4 w-11/12 ${PULSE}`} />
          <div className={`h-4 w-4/5 ${PULSE}`} />
        </div>

        <div className="space-y-3 pt-2">
          <div className={`h-6 w-56 ${PULSE}`} />
          <div className="space-y-2">
            <div className={`h-4 w-full ${PULSE}`} />
            <div className={`h-4 w-10/12 ${PULSE}`} />
            <div className={`h-4 w-11/12 ${PULSE}`} />
            <div className={`h-4 w-3/4 ${PULSE}`} />
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <div className={`h-6 w-48 ${PULSE}`} />
          <div className="space-y-2 pl-5">
            <div className={`h-4 w-5/6 ${PULSE}`} />
            <div className={`h-4 w-4/5 ${PULSE}`} />
            <div className={`h-4 w-2/3 ${PULSE}`} />
          </div>
        </div>
      </div>

      <footer className="mt-12 grid grid-cols-1 gap-3 border-t border-border pt-6 sm:grid-cols-2 sm:gap-4">
        <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card/60 px-3.5 py-3 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-1">
          <div className={`h-3 w-12 ${PULSE}`} />
          <div className={`h-4 w-40 ${PULSE}`} />
        </div>
        <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card/60 px-3.5 py-3 sm:items-end sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-1">
          <div className={`h-3 w-12 ${PULSE}`} />
          <div className={`h-4 w-44 ${PULSE}`} />
        </div>
      </footer>
    </LectureShellSkeletonFrame>
  );
}
