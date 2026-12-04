import { cn } from "@/lib/utils";

interface NewsLogoProps {
  className?: string;
}

export const NEWS_BRAND_ICON_SRC = "/pwa-icon-192.png?v=5";

/**
 * News brand mark (CrisNe circular #0866FF character emblem paired with Fraunces italic News wordmark).
 */
export function NewsLogo({ className }: NewsLogoProps) {
  return (
    <span className={cn("inline-flex select-none items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- static small PWA icon rendered inside brand mark */}
      <img
        data-splash-target=""
        src={NEWS_BRAND_ICON_SRC}
        alt=""
        aria-hidden="true"
        width={36}
        height={36}
        decoding="async"
        className="size-8 shrink-0 rounded-full object-contain sm:size-9"
      />
      <span className="font-news-brand text-lg font-semibold italic leading-none tracking-tight text-foreground sm:text-xl">
        News
      </span>
    </span>
  );
}
