const SKELETON_CARD_SHAPES = [
  {
    meta: "w-36",
    hasBadge: true,
    title1: "w-11/12",
    title2: "w-2/3",
    tldr2: "w-4/5",
    tags: ["w-10", "w-16", "w-12"],
  },
  {
    meta: "w-28",
    hasBadge: true,
    title1: "w-5/6",
    title2: null,
    tldr2: "w-3/4",
    tags: ["w-12", "w-14"],
  },
  {
    meta: "w-40",
    hasBadge: false,
    title1: "w-full",
    title2: "w-3/5",
    tldr2: "w-5/6",
    tags: ["w-10", "w-14", "w-16"],
  },
  {
    meta: "w-32",
    hasBadge: true,
    title1: "w-10/12",
    title2: null,
    tldr2: "w-2/3",
    tags: ["w-14", "w-10"],
  },
  {
    meta: "w-36",
    hasBadge: false,
    title1: "w-11/12",
    title2: "w-1/2",
    tldr2: "w-4/5",
    tags: ["w-12", "w-16"],
  },
  {
    meta: "w-24",
    hasBadge: false,
    title1: "w-3/4",
    title2: null,
    tldr2: "w-3/5",
    tags: ["w-10", "w-12", "w-14"],
  },
];

const PULSE_BAR = "rounded bg-muted motion-safe:animate-pulse";

export function NewsFeedListSkeleton() {
  return (
    <div role="status" aria-label="Đang tải danh sách tin">
      {SKELETON_CARD_SHAPES.map((row, idx) => (
        <div
          key={idx}
          className={`border-b border-border/80 px-4 py-3.5 sm:px-5 sm:py-4 ${
            idx === 0 ? "xl:bg-card" : ""
          }`}
        >
          <div className="flex h-4 items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-full bg-muted/85 motion-safe:animate-pulse" />
            <span className="size-3.5 shrink-0 rounded bg-muted/70 motion-safe:animate-pulse" />
            <div className={`h-3 ${row.meta} rounded bg-muted/70 motion-safe:animate-pulse`} />
            {row.hasBadge && (
              <div className="ml-auto h-4 w-10 shrink-0 rounded-full bg-muted/65 motion-safe:animate-pulse" />
            )}
          </div>

          <div className="mt-1.5 space-y-1.5">
            <div className={`h-5 ${row.title1} rounded bg-muted/85 motion-safe:animate-pulse`} />
            {row.title2 && (
              <div className={`h-5 ${row.title2} rounded bg-muted/70 motion-safe:animate-pulse`} />
            )}
          </div>

          <div className="mt-1.5 hidden space-y-1.5 sm:block">
            <div className="h-4 w-full rounded bg-muted/55 motion-safe:animate-pulse" />
            <div className={`h-4 ${row.tldr2} rounded bg-muted/45 motion-safe:animate-pulse`} />
          </div>

          <div className="mt-2 flex items-center gap-1">
            {row.tags.map((widthClass, tagIdx) => (
              <div
                key={tagIdx}
                className={`h-4 ${widthClass} rounded bg-muted/60 motion-safe:animate-pulse`}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function NewsReaderSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải bài"
      className="@container hidden min-h-0 min-w-0 flex-1 flex-col bg-card xl:flex"
    >
      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="mx-auto w-full max-w-180 px-8 py-8">
          <div className="flex h-4 items-center gap-1.5">
            <div className={`size-3.5 shrink-0 ${PULSE_BAR}`} />
            <div className={`h-3 w-44 ${PULSE_BAR}`} />
            <div className="h-4 w-20 rounded-md bg-muted/70 motion-safe:animate-pulse" />
          </div>

          <div className="mt-2.5 space-y-2">
            <div className="h-8 w-11/12 rounded bg-muted/85 motion-safe:animate-pulse sm:h-9" />
            <div className="h-8 w-3/5 rounded bg-muted/75 motion-safe:animate-pulse sm:h-9" />
          </div>

          <div className="mt-4 flex items-center gap-1.5 border-b border-border pb-4">
            <div className="h-8 w-32 rounded-full bg-muted/75 motion-safe:animate-pulse" />
            <div className="h-8 w-24 rounded-full bg-muted/65 motion-safe:animate-pulse" />
          </div>

          <div className="mt-6 space-y-2.5 border-l-2 border-border pl-4">
            <div className={`h-4 w-full ${PULSE_BAR}`} />
            <div className={`h-4 w-11/12 ${PULSE_BAR}`} />
            <div className={`h-4 w-3/4 ${PULSE_BAR}`} />
          </div>

          <div className="mt-7">
            <div className={`h-3.5 w-14 ${PULSE_BAR}`} />
            <div className="mt-3 space-y-3 pl-5">
              <div className={`h-4 w-11/12 ${PULSE_BAR}`} />
              <div className={`h-4 w-5/6 ${PULSE_BAR}`} />
              <div className={`h-4 w-4/5 ${PULSE_BAR}`} />
            </div>
          </div>

          <div className="mt-7 border-t border-border pb-4 pt-5">
            <div className={`h-3.5 w-10 ${PULSE_BAR}`} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <div className="h-5 w-14 rounded-md bg-muted/70 motion-safe:animate-pulse" />
              <div className="h-5 w-20 rounded-md bg-muted/65 motion-safe:animate-pulse" />
              <div className="h-5 w-12 rounded-md bg-muted/60 motion-safe:animate-pulse" />
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <div className="h-8 flex-1 rounded-lg bg-muted/55 motion-safe:animate-pulse" />
              <div className="h-8 w-16 rounded-lg bg-muted/65 motion-safe:animate-pulse" />
            </div>
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-border/80 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
        <div className="mx-auto flex w-full max-w-180 items-center gap-2">
          <div className="h-9 w-20 rounded-md bg-muted/70 motion-safe:animate-pulse" />
          <div className="h-9 w-20 rounded-md bg-muted/60 motion-safe:animate-pulse" />
          <div className="ml-auto hidden h-3.5 w-36 rounded bg-muted/45 motion-safe:animate-pulse lg:block" />
        </div>
      </div>
    </div>
  );
}
