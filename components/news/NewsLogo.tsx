import {
  NEWS_BRAND_ICON_SRC,
  NEWS_BRAND_ICON_SRCSET,
} from "@/lib/pwa/brand-assets";
import { cn } from "@/lib/utils";

export { NEWS_BRAND_ICON_SRC };

interface NewsLogoProps {
  className?: string;
}

/**
 * News brand mark (CGent circular #07080C geometric emblem paired with Fraunces italic News wordmark).
 */
export function NewsLogo({ className }: NewsLogoProps) {
  return (
    <span className={cn("inline-flex select-none items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- static small PWA icon rendered inside brand mark */}
      <img
        data-splash-target=""
        src={NEWS_BRAND_ICON_SRC}
        srcSet={NEWS_BRAND_ICON_SRCSET}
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
