import { NEWS_BRAND_ICON_SRC } from "./NewsLogo";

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
    <div className="news-loader-enter flex flex-col items-center justify-center gap-3.5 select-none">
      <div
        className={`relative flex items-center justify-center ${
          isMedium ? "size-16" : "size-12"
        }`}
      >
        <span
          aria-hidden="true"
          className="news-loader-halo pointer-events-none absolute -inset-2 rounded-full"
        />
        <span
          aria-hidden="true"
          className="news-loader-orbit pointer-events-none absolute inset-0 rounded-full"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={NEWS_BRAND_ICON_SRC}
          alt=""
          aria-hidden="true"
          width={isMedium ? 48 : 36}
          height={isMedium ? 48 : 36}
          decoding="async"
          className={`relative rounded-full object-contain ${
            isMedium ? "size-12" : "size-9"
          }`}
        />
      </div>

      {showWordmark && (
        <span className="font-news-brand text-xl font-semibold italic leading-none tracking-tight text-foreground">
          News
        </span>
      )}

      <div
        aria-hidden="true"
        className={`news-loader-flow-track h-1 rounded-full ${
          isMedium ? "w-28" : "w-24"
        }`}
      >
        <span className="news-loader-flow-bar" />
      </div>

      {caption && <span className="text-xs text-muted-foreground">{caption}</span>}
    </div>
  );
}

export function NewsFeedListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải danh sách tin"
      className="flex h-full min-h-72 w-full items-center justify-center px-6 py-12"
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
