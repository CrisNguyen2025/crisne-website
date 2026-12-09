import { CGentMark } from "@/components/ui/cgent-logo";

interface NewsFlowLoaderProps {
  size?: "md" | "sm";
  showWordmark?: boolean;
  caption?: string;
}

export function NewsFlowLoader({
  size = "sm",
  showWordmark = false,
  caption,
}: NewsFlowLoaderProps) {
  const isMedium = size === "md";

  return (
    <div
      data-news-flow-loader=""
      className={`news-loader-enter flex flex-col items-center justify-center select-none ${
        isMedium ? "gap-4 sm:gap-3.5" : "gap-3.5 sm:gap-3"
      }`}
    >
      <div
        className={`relative flex items-center justify-center ${
          isMedium ? "size-24 sm:size-20" : "size-18 sm:size-14"
        }`}
      >
        <span
          aria-hidden="true"
          className="news-loader-halo pointer-events-none absolute -inset-3 rounded-full"
        />
        <span
          aria-hidden="true"
          className="news-loader-orbit pointer-events-none absolute inset-0 rounded-full"
        />
        <CGentMark
          size={isMedium ? 72 : 52}
          className={`relative rounded-full shadow-xs ${
            isMedium ? "size-18 sm:size-15" : "size-13 sm:size-10"
          }`}
        />
      </div>

      {showWordmark && (
        <span className="font-news-brand text-2xl font-semibold italic leading-none tracking-tight text-foreground sm:text-xl">
          News
        </span>
      )}

      <div
        aria-hidden="true"
        className={`news-loader-flow-track h-1.5 rounded-full sm:h-1 ${
          isMedium ? "w-36 sm:w-32" : "w-32 sm:w-24"
        }`}
      >
        <span className="news-loader-flow-bar" />
      </div>

      {caption && (
        <span className="text-sm font-medium text-muted-foreground sm:text-xs">
          {caption}
        </span>
      )}
    </div>
  );
}

export function NewsFeedListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải danh sách tin"
      className="flex min-h-72 w-full flex-1 items-center justify-center px-6 py-8"
    >
      <NewsFlowLoader size="sm" caption="Đang tải tin…" />
    </div>
  );
}

export function NewsReaderSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải bài"
      className="@container hidden min-h-0 min-w-0 flex-1 flex-col items-center justify-center bg-card px-8 xl:flex"
    >
      <div aria-hidden="true" className="news-loader-flow-track h-1 w-24 rounded-full">
        <span className="news-loader-flow-bar" />
      </div>
    </div>
  );
}
