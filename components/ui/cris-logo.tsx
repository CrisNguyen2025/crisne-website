import { cn } from "@/lib/utils";

interface CrisLogoProps {
  className?: string;
}

/**
 * Clean editorial wordmark for Cris in a kinetic Brand Cobalt & Sky Blue gradient
 * paired with a subtle twinkling four-point spark, harmonized with NewsLogo and the #0866FF emblem.
 */
export function CrisLogo({ className }: CrisLogoProps) {
  return (
    <span className={cn("relative inline-flex select-none items-start", className)}>
      <span className="cris-wordmark-kinetic font-news-brand pr-0.5 text-lg font-semibold italic leading-none tracking-tight sm:text-xl">
        Cris
      </span>
      <svg
        data-cris-spark="true"
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="currentColor"
        className="cris-spark-twinkle -ml-0.5 -mt-1 size-3 shrink-0 text-[#38BDF8]"
      >
        <path d="M8 1C8.5 5.2 10.8 7.5 15 8C10.8 8.5 8.5 10.8 8 15C7.5 10.8 5.2 8.5 1 8C5.2 7.5 7.5 5.2 8 1Z" />
      </svg>
    </span>
  );
}
