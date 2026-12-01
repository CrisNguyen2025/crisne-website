import { cn } from "@/lib/utils";

interface NewsLogoProps {
  className?: string;
}

export const NEWS_BRAND_ICON_SRC = "/pwa-icon-192.png?v=3";

/**
 * News brand mark (CrisNe circular #0866FF character emblem paired with Fraunces italic News wordmark).
 */
export function NewsLogo({ className }: NewsLogoProps) {
  return (
    <span className={cn("inline-flex select-none items-center gap-2", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        data-splash-target=""
        src={NEWS_BRAND_ICON_SRC}
        alt=""
        aria-hidden="true"
        width={28}
        height={28}
        decoding="async"
        className="h-6 w-6 shrink-0 rounded-full object-contain sm:h-7 sm:w-7"
      />
      <span className="font-news-brand text-lg font-semibold italic leading-none tracking-tight text-foreground sm:text-xl">
        News
      </span>
    </span>
  );
}
