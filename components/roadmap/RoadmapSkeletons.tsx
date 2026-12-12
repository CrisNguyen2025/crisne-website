import type { ReactNode } from "react";

const SIDEBAR_GROUPS = [
  { items: ["w-4/5", "w-3/4", "w-2/3"] },
  { items: ["w-3/4", "w-3/5", "w-4/5"] },
];

const TOPIC_CARD_ROWS = ["w-4/5", "w-11/12", "w-3/4", "w-2/3"];

const PILL = "skeleton-shimmer rounded-full";
const HEADING = "skeleton-shimmer rounded-lg";
const BADGE = "skeleton-shimmer rounded-xl";

function LectureShellSkeletonFrame({
  ariaLabel,
  children,
}: {
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-label={ariaLabel} className="flex min-h-dvh w-full flex-col">
      <header className="sticky top-0 z-30 hidden h-14 w-full border-b border-border/60 bg-background lg:block lg:[view-transition-name:lecture-top-header]">
        <div className="mx-auto flex h-full w-full items-center gap-3 px-8">
          <div className="flex shrink-0 items-center gap-2">
            <div className={`size-6 ${PILL}`} />
            <div className={`h-4 w-14 ${PILL}`} />
          </div>
          <div className={`ml-2 h-4 w-28 ${PILL}`} />
          <div className="mx-auto hidden h-9 w-full max-w-sm rounded-lg bg-secondary/60 sm:block" />
          <div className="flex shrink-0 items-center gap-2">
            <div className={`h-8 w-16 ${HEADING}`} />
            <div className={`h-8 w-16 ${HEADING}`} />
          </div>
        </div>
      </header>

      <div className="w-full flex-1 overflow-x-clip">
        <div className="flex min-h-dvh w-full lg:min-h-[calc(100dvh-3.5rem)]">
          <aside
            aria-hidden="true"
            className="hidden lg:flex lg:w-66 shrink-0 sticky top-14 h-[calc(100dvh-3.5rem)] flex-col border-r border-border/60 bg-[var(--editorial-sidebar)] lg:[view-transition-name:lecture-left-sidebar]"
          >
            <div className="flex-1 overflow-hidden px-3 py-6">
              <div className="roadmap-skeleton-delayed space-y-3.5">
                <div className={`mx-2 h-3.5 w-20 ${PILL}`} />
                {SIDEBAR_GROUPS.map((group, groupIdx) => (
                  <div key={groupIdx} className="space-y-1.5 pt-2">
                    <div className="flex items-center gap-2 px-2 py-1.5">
                      <div className={`h-4 w-28 ${PILL}`} />
                      <div className={`ml-auto h-3.5 w-5 ${PILL}`} />
                    </div>
                    <div className="space-y-1 pl-3">
                      {group.items.map((widthClass, itemIdx) => (
                        <div key={itemIdx} className="flex min-h-8 items-center gap-2 px-2 py-1.5">
                          <div className={`size-3.5 shrink-0 ${PILL}`} />
                          <div className={`h-3.5 ${widthClass} ${PILL}`} />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>

          <div className="relative flex min-w-0 flex-1 flex-col">
            <main className="flex w-full flex-1 justify-center gap-10 px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-20 sm:px-6 lg:px-10 lg:pt-8">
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
        <div className="mb-3 hidden items-center lg:flex">
          <div className={`h-4 w-14 ${PILL}`} />
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <div className={`h-8 w-3/5 sm:h-10 lg:h-12 ${HEADING}`} />
          <div className={`h-3.5 w-16 sm:hidden ${PILL}`} />
        </div>
        <div className="mt-2 space-y-2 sm:mt-3">
          <div className={`h-4 w-11/12 sm:h-5 ${PILL}`} />
          <div className={`h-4 w-3/5 sm:h-5 ${PILL}`} />
        </div>
        <div className={`mt-4 hidden h-4 w-48 sm:block ${PILL}`} />
        <div className={`mt-2.5 hidden h-1.5 w-full sm:block ${PILL}`} />
      </header>

      <div className="mt-3.5 space-y-6 sm:mt-8 sm:space-y-8">
        <section>
          <div className="hidden items-center justify-between gap-2 pt-6 sm:flex">
            <div className={`h-7 w-36 sm:h-8 ${HEADING}`} />
            <div className={`h-8 w-24 ${PILL}`} />
          </div>

          <div className="flex flex-wrap gap-1.5 sm:hidden">
            <div className={`h-7 w-18 ${PILL}`} />
            <div className={`h-7 w-24 ${PILL}`} />
            <div className={`h-7 w-22 ${PILL}`} />
            <div className={`h-7 w-20 ${PILL}`} />
          </div>

          <div className="mt-4 divide-y divide-border/60 sm:mt-5 sm:space-y-3.5 sm:divide-y-0">
            <div className="sm:rounded-2xl sm:bg-secondary/55">
              <div className="flex items-center gap-3 py-3 sm:px-4 sm:py-3.5">
                <div className={`hidden size-8 shrink-0 sm:block ${BADGE}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className={`h-5 w-40 ${PILL}`} />
                    <div className={`h-4 w-8 ${PILL}`} />
                  </div>
                  <div className="mt-2 hidden items-center gap-2 sm:flex">
                    <div className={`h-1 flex-1 ${PILL}`} />
                    <div className={`h-3.5 w-16 ${PILL}`} />
                  </div>
                </div>
              </div>
              <ul className="hidden pb-2 pt-0.5 sm:block sm:px-4 sm:pt-1.5">
                {TOPIC_CARD_ROWS.map((widthClass, idx) => (
                  <li key={idx} className="flex min-h-11 items-center gap-2.5 px-1.5 py-2.5 sm:gap-3">
                    <span className={`size-3 shrink-0 sm:size-3.5 ${PILL}`} />
                    <div className={`h-4 ${widthClass} ${PILL}`} />
                  </li>
                ))}
              </ul>
            </div>

            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 py-3 sm:rounded-2xl sm:bg-secondary/55 sm:px-4 sm:py-3.5"
              >
                <div className={`hidden size-8 shrink-0 sm:block ${BADGE}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className={`h-5 ${idx === 1 ? "w-44" : "w-36"} ${PILL}`} />
                    <div className={`h-4 w-8 ${PILL}`} />
                  </div>
                  <div className="mt-2 hidden items-center gap-2 sm:flex">
                    <div className={`h-1 flex-1 ${PILL}`} />
                  </div>
                </div>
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
        <div className="mb-3 hidden h-8 items-center gap-2 md:flex">
          <div className={`h-3.5 w-20 ${PILL}`} />
          <div className={`h-3.5 w-28 ${PILL}`} />
        </div>
        <div className="space-y-2">
          <div className={`h-8 w-11/12 sm:h-9 lg:h-10 ${HEADING}`} />
          <div className={`h-8 w-2/3 sm:h-9 lg:h-10 ${HEADING}`} />
        </div>
        <div className="mt-3 space-y-2">
          <div className={`h-4 w-full sm:h-5 ${PILL}`} />
          <div className={`h-4 w-4/5 sm:h-5 ${PILL}`} />
        </div>
        <div className="mt-5 flex items-center justify-between pb-4">
          <div className={`h-6 w-22 ${PILL}`} />
          <div className={`h-4 w-32 ${PILL}`} />
        </div>
      </header>

      <div className="mt-7 space-y-7">
        <div className="space-y-3">
          <div className={`h-4 w-full ${PILL}`} />
          <div className={`h-4 w-11/12 ${PILL}`} />
          <div className={`h-4 w-5/6 ${PILL}`} />
          <div className={`h-4 w-3/4 ${PILL}`} />
        </div>

        <div className="space-y-3.5 pt-1">
          <div className={`h-6 w-52 ${HEADING}`} />
          <div className="space-y-3">
            <div className={`h-4 w-full ${PILL}`} />
            <div className={`h-4 w-10/12 ${PILL}`} />
            <div className={`h-4 w-11/12 ${PILL}`} />
            <div className={`h-4 w-2/3 ${PILL}`} />
          </div>
        </div>

        <div className="h-32 w-full rounded-2xl bg-secondary/55" />
      </div>

      <footer className="mt-10 grid grid-cols-2 gap-2.5 pt-5 sm:mt-12 sm:gap-4 sm:pt-6">
        <div className="flex min-h-16 flex-col justify-center gap-1.5 rounded-xl bg-secondary/55 px-3 py-2.5 sm:bg-transparent sm:px-0 sm:py-1">
          <div className={`h-3 w-12 ${PILL}`} />
          <div className={`h-4 w-4/5 ${PILL}`} />
        </div>
        <div className="flex min-h-16 flex-col items-end justify-center gap-1.5 rounded-xl bg-secondary/55 px-3 py-2.5 sm:bg-transparent sm:px-0 sm:py-1">
          <div className={`h-3 w-12 ${PILL}`} />
          <div className={`h-4 w-4/5 ${PILL}`} />
        </div>
      </footer>
    </LectureShellSkeletonFrame>
  );
}
