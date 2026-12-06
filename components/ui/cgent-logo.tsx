import { useId } from "react";
import { cn } from "@/lib/utils";

export interface CGentMarkProps {
  size?: number;
  className?: string;
  "data-splash-target"?: string;
}

/**
 * Geometric CGent circular emblem: deep obsidian (#07080C) badge with precision
 * architectural CG monogram and electric cyan/cobalt (#38BDF8 -> #0EA5E9) accent.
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
  const accentId = `cgent-accent-${uid}`;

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
        <linearGradient id={bgId} x1="20" y1="10" x2="108" y2="118" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0E131F" />
          <stop offset="55%" stopColor="#07080C" />
          <stop offset="100%" stopColor="#050609" />
        </linearGradient>
        <radialGradient
          id={glowId}
          cx="86"
          cy="44"
          r="64"
          gradientUnits="userSpaceOnUse"
        >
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

      {/* Crisp geometric C */}
      <path
        d="M 54.54 50.62 A 18 18 0 1 0 54.54 77.38"
        stroke="#F8FAFC"
        strokeWidth="10"
        strokeLinecap="round"
      />

      {/* Seamless geometric G flowing into electric cyan/cobalt */}
      <path
        d="M 96.54 50.62 A 18 18 0 1 0 102.5 64 H 85"
        stroke={`url(#${accentId})`}
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Agentic 4-point cyan spark */}
      <path
        d="M 101 29 C 101.55 33.1 103.9 35.45 108 36 C 103.9 36.55 101.55 38.9 101 43 C 100.45 38.9 98.1 36.55 94 36 C 98.1 35.45 100.45 33.1 101 29 Z"
        fill="#38BDF8"
      />
    </svg>
  );
}

export interface CGentLogoProps {
  className?: string;
  showMark?: boolean;
  markSize?: number;
}

/**
 * Sharp geometric CGent wordmark (optionally paired with CGentMark) and
 * subtle electric cyan spark harmonizing with Cbot mascot accents.
 */
export function CGentLogo({
  className,
  showMark = false,
  markSize = 32,
}: CGentLogoProps) {
  return (
    <span className={cn("relative inline-flex select-none items-center gap-2.5", className)}>
      {showMark && <CGentMark size={markSize} />}
      <span className="relative inline-flex items-start">
        <span className="cgent-wordmark font-sans pr-0.5 text-lg font-bold leading-none tracking-tight sm:text-xl">
          CGent
        </span>
        <svg
          data-cgent-spark="true"
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="#38BDF8"
          className="cgent-spark -ml-0.5 -mt-1 size-3 shrink-0"
        >
          <path d="M8 1C8.5 5.2 10.8 7.5 15 8C10.8 8.5 8.5 10.8 8 15C7.5 10.8 5.2 8.5 1 8C5.2 7.5 7.5 5.2 8 1Z" />
        </svg>
      </span>
    </span>
  );
}
