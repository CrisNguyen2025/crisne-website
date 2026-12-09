import { useId } from "react";
import { cn } from "@/lib/utils";

export interface CGentMarkProps {
  size?: number;
  className?: string;
  "data-splash-target"?: string;
}

/**
 * Sculpted CGent Liquid Glass Codex circular emblem (0ms inline vector matching the 3B raster master):
 * layered frosted-glass C shell embracing a folded electric-cyan G ribbon on deep obsidian (#07080C).
 */
export function CGentMark({
  size = 36,
  className,
  ...rest
}: CGentMarkProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const bgId = `cgent-bg-${uid}`;
  const glowId = `cgent-glow-${uid}`;
  const rimId = `cgent-rim-${uid}`;
  const glassOuterId = `cgent-glass-outer-${uid}`;
  const glassInnerId = `cgent-glass-inner-${uid}`;
  const cyanTopId = `cgent-cyan-top-${uid}`;
  const cyanFoldId = `cgent-cyan-fold-${uid}`;

  return (
    <svg
      viewBox="0 0 128 128"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 select-none", className)}
      {...rest}
    >
      <defs>
        <linearGradient id={bgId} x1="18" y1="8" x2="110" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#121826" />
          <stop offset="50%" stopColor="#07080C" />
          <stop offset="100%" stopColor="#040508" />
        </linearGradient>
        <radialGradient id={glowId} cx="86" cy="64" r="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.24" />
          <stop offset="55%" stopColor="#0EA5E9" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#07080C" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={rimId} x1="12" y1="10" x2="116" y2="118" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.46" />
          <stop offset="48%" stopColor="#334155" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.28" />
        </linearGradient>
        <linearGradient id={glassOuterId} x1="22" y1="24" x2="88" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="42%" stopColor="#CBD5E1" stopOpacity="0.68" />
          <stop offset="76%" stopColor="#94A3B8" stopOpacity="0.46" />
          <stop offset="100%" stopColor="#E2E8F0" stopOpacity="0.82" />
        </linearGradient>
        <linearGradient id={glassInnerId} x1="26" y1="38" x2="86" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#E2E8F0" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#BAE6FD" stopOpacity="0.38" />
        </linearGradient>
        <linearGradient id={cyanTopId} x1="64" y1="58" x2="103" y2="69" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="50%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
        <linearGradient id={cyanFoldId} x1="98" y1="62" x2="88" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>

      <circle cx="64" cy="64" r="64" fill={`url(#${bgId})`} />
      <circle cx="64" cy="64" r="60" fill={`url(#${glowId})`} />
      <circle cx="64" cy="64" r="63.25" stroke={`url(#${rimId})`} strokeWidth="1.5" />

      {/* Layered optical-glass C shell */}
      <path
        d="M 92.47 36.57 A 41 41 0 1 0 92.47 91.43 L 80.95 81.06 A 25.5 25.5 0 1 1 80.95 46.94 Z"
        fill={`url(#${glassOuterId})`}
        stroke="#F8FAFC"
        strokeOpacity="0.58"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Internal liquid-glass refraction sweep */}
      <path
        d="M 86.4 42.2 A 34 34 0 0 0 28.5 64 A 34 34 0 0 0 79.8 92.8 A 28 28 0 0 1 36.5 64 A 28 28 0 0 1 82.8 46.5 Z"
        fill={`url(#${glassInnerId})`}
      />

      {/* Folded sapphire-cyan G ribbon */}
      <path
        d="M 96 59 L 103 68 C 101.6 76.2 97.6 83.2 91.8 88.2 L 85.4 81.8 C 89.4 77.8 92.1 73.2 93.2 68 Z"
        fill={`url(#${cyanFoldId})`}
        stroke="#7DD3FC"
        strokeOpacity="0.45"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <path
        d="M 64 59 H 96 L 103 68 H 73 Z"
        fill={`url(#${cyanTopId})`}
        stroke="#E0F2FE"
        strokeOpacity="0.65"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface CGentLogoProps {
  className?: string;
  showMark?: boolean;
  showSparkles?: boolean;
  size?: "sm" | "md" | "lg";
  markSize?: number;
}

const MAGIC_STAR_PATH =
  "M80 0C80 0 84.2846 41.2925 101.496 58.504C118.707 75.7154 160 80 160 80C160 80 118.707 84.2846 101.496 101.496C84.2846 118.707 80 160 80 160C80 160 75.7154 118.707 58.504 101.496C41.2925 84.2846 0 80 0 80C0 80 41.2925 75.7154 58.504 58.504C75.7154 41.2925 80 0 80 0Z";

const WORDMARK_SIZE_CLASS: Record<NonNullable<CGentLogoProps["size"]>, string> = {
  sm: "text-sm sm:text-base",
  md: "text-lg sm:text-xl",
  lg: "text-2xl sm:text-3xl",
};

const SPARKLE_SPECS = [
  { slot: "cgent-sparkle-1", tone: "cgent-sparkle-primary", size: 11, compact: true },
  { slot: "cgent-sparkle-2", tone: "cgent-sparkle-secondary", size: 8, compact: true },
  { slot: "cgent-sparkle-3", tone: "cgent-sparkle-primary", size: 7, compact: false },
  { slot: "cgent-sparkle-4", tone: "cgent-sparkle-secondary", size: 9, compact: false },
] as const;

/**
 * AI Agent CGent wordmark with spectral cyan-indigo-violet shimmer and
 * Magic UI-inspired 4-point micro-sparkles (pure GPU CSS keyframes, 0ms hydration cost).
 */
export function CGentLogo({
  className,
  showMark = false,
  showSparkles = true,
  size = "md",
  markSize = 32,
}: CGentLogoProps) {
  const isCompact = size === "sm";
  const sparkles = isCompact
    ? SPARKLE_SPECS.filter((s) => s.compact)
    : SPARKLE_SPECS;

  return (
    <span className={cn("relative inline-flex select-none items-center gap-2.5", className)}>
      {showMark && <CGentMark size={markSize} />}
      <span className="relative inline-block">
        {showSparkles &&
          sparkles.map((sparkle) => (
            <svg
              key={sparkle.slot}
              data-cgent-spark="true"
              aria-hidden="true"
              viewBox="0 0 160 160"
              width={isCompact ? sparkle.size - 2 : sparkle.size}
              height={isCompact ? sparkle.size - 2 : sparkle.size}
              fill="currentColor"
              className={cn("cgent-sparkle", sparkle.slot, sparkle.tone)}
            >
              <path d={MAGIC_STAR_PATH} />
            </svg>
          ))}
        <span
          className={cn(
            "cgent-wordmark relative z-0 inline-block font-sans pr-1 font-bold leading-none tracking-tight",
            WORDMARK_SIZE_CLASS[size]
          )}
        >
          CGent
        </span>
      </span>
    </span>
  );
}
