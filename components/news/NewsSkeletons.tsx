import { useId } from "react";

interface NewsFlowLoaderProps {
  size?: "md" | "sm";
  showWordmark?: boolean;
  caption?: string;
}

function NewsLoaderEmblem({ size, className }: { size: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bgId = `news-loader-bg-${uid}`;
  const glowId = `news-loader-glow-${uid}`;
  const rimId = `news-loader-rim-${uid}`;
  const accentId = `news-loader-accent-${uid}`;

  return (
    <svg
      viewBox="0 0 128 128"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`shrink-0 select-none ${className ?? ""}`}
    >
      <defs>
        <linearGradient id={bgId} x1="20" y1="10" x2="108" y2="118" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0E131F" />
          <stop offset="55%" stopColor="#07080C" />
          <stop offset="100%" stopColor="#050609" />
        </linearGradient>
        <radialGradient id={glowId} cx="86" cy="44" r="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.22" />
          <stop offset="55%" stopColor="#38BDF8" stopOpacity="0.05" />
          <stop offset="100%" stopColor="#07080C" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={rimId} x1="16" y1="14" x2="112" y2="114" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.48" />
          <stop offset="50%" stopColor="#1E293B" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.26" />
        </linearGradient>
        <linearGradient id={accentId} x1="66" y1="48" x2="104" y2="76" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="36%" stopColor="#F8FAFC" />
          <stop offset="72%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
      </defs>
      <circle cx="64" cy="64" r="64" fill={`url(#${bgId})`} />
      <circle cx="64" cy="64" r="58" fill={`url(#${glowId})`} />
      <circle cx="64" cy="64" r="61.25" stroke={`url(#${rimId})`} strokeWidth="1.5" />
      <path
        d="M 54.54 50.62 A 18 18 0 1 0 54.54 77.38"
        stroke="#F8FAFC"
        strokeWidth="10"
        strokeLinecap="round"
      />
      <path
        d="M 96.54 50.62 A 18 18 0 1 0 102.5 64 H 85"
        stroke={`url(#${accentId})`}
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 101 29 C 101.55 33.1 103.9 35.45 108 36 C 103.9 36.55 101.55 38.9 101 43 C 100.45 38.9 98.1 36.55 94 36 C 98.1 35.45 100.45 33.1 101 29 Z"
        fill="#38BDF8"
      />
    </svg>
  );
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
        <NewsLoaderEmblem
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
