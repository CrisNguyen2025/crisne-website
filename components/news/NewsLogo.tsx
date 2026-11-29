import { cn } from "@/lib/utils";

interface NewsLogoProps {
  className?: string;
}

/**
 * News brand mark (Cat-Ear digest stack in accent strokes paired with Fraunces italic News wordmark).
 */
export function NewsLogo({ className }: NewsLogoProps) {
  return (
    <span className={cn("inline-flex select-none items-center gap-2", className)}>
      <svg
        data-splash-target=""
        aria-hidden="true"
        viewBox="0 0 36 30"
        fill="none"
        className="h-5 w-auto shrink-0 text-[var(--editorial-accent-rail)] sm:h-6"
      >
        <path
          d="M3.5 11.2L8.2 4.2L13.2 8.8C16 8.2 19.5 8.2 22.3 8.8L27.3 4.2L32 11.2"
          stroke="currentColor"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M3.5 18H21.5"
          stroke="currentColor"
          strokeWidth="3.4"
          strokeLinecap="round"
        />
        <path
          d="M3.5 25.4H13"
          stroke="currentColor"
          strokeWidth="3.4"
          strokeLinecap="round"
        />
      </svg>
      <span className="font-news-brand text-lg font-semibold italic leading-none tracking-tight text-foreground sm:text-xl">
        News
      </span>
    </span>
  );
}
