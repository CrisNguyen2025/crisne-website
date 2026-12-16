import type { CSSProperties } from "react";
import { DIGEST_TIER_LABELS } from "@/lib/roadmap/digest-facets";
import { cn } from "@/lib/utils";

export type DigestTone = "open" | "waiting" | "remembered" | "lapsed";

export interface DigestStairTile {
  id: string;
  number: number;
  tier: number;
  tone: DigestTone;
}

export const DIGEST_TONE_CLASS: Record<DigestTone, string> = {
  open: "bg-foreground text-background",
  waiting: "bg-muted-foreground text-background",
  remembered: "bg-primary text-primary-foreground",
  lapsed: "bg-review-lapse text-review-lapse-foreground",
};

const TIERS = DIGEST_TIER_LABELS.map((_, tier) => tier);
// Bậc càng cao càng ít chỗ phía trên. Số đếm bên dưới vẫn là số thật.
const maxTiles = (tier: number) => 6 - tier;

const SIZE_CLASS = {
  full: "h-48 [--rise:1.5rem] [--base:0.875rem] [--tile:1.375rem] [--gap:0.25rem]",
  compact:
    "h-22 [--rise:0.625rem] [--base:0.375rem] [--tile:0.625rem] [--gap:0.1875rem] lg:h-48 lg:[--rise:1.5rem] lg:[--base:0.875rem] lg:[--tile:1.375rem] lg:[--gap:0.25rem]",
};

function tileStyle(tier: number, position: number): CSSProperties {
  return {
    transform: `translate(${tier * 100}%, calc(-1 * (var(--base) + ${tier} * var(--rise) + var(--gap) + ${position} * (var(--tile) + var(--gap)))))`,
  };
}

const TILE_CLASS =
  "absolute bottom-0 left-0 flex h-(--tile) w-1/5 px-1 transition-transform duration-700 ease-out motion-reduce:transition-none";

/** Mỗi bài đã học là một viên trên bậc nhớ của nó. */
export function DigestStairs({
  otherCounts,
  tiles,
  isCompact = false,
}: {
  // Số bài mỗi bậc, không tính các bài trong lượt
  otherCounts: number[];
  tiles: DigestStairTile[];
  isCompact?: boolean;
}) {
  const counts = TIERS.map(
    (tier) =>
      (otherCounts[tier] ?? 0) + tiles.filter((t) => t.tier === tier).length
  );
  const restTiles = TIERS.map((tier) => {
    const inRound = tiles.filter((t) => t.tier === tier).length;
    return Math.max(
      0,
      Math.min(otherCounts[tier] ?? 0, maxTiles(tier) - inRound)
    );
  });
  const label = TIERS.map(
    (tier) => `${DIGEST_TIER_LABELS[tier]} ${counts[tier]} bài`
  ).join(", ");

  return (
    <div className="w-full max-w-sm">
      <div
        role="img"
        aria-label={`Bậc nhớ: ${label}`}
        className={cn(
          "relative w-full",
          SIZE_CLASS[isCompact ? "compact" : "full"]
        )}
      >
        {TIERS.map((tier) => (
          <span
            key={`step-${tier}`}
            className="absolute bottom-0 w-1/5 rounded-tl-lg bg-border first:rounded-bl-lg last-of-type:rounded-r-lg"
            style={{
              left: `${tier * 20}%`,
              height: `calc(var(--base) + ${tier} * var(--rise))`,
            }}
          />
        ))}
        {TIERS.flatMap((tier) =>
          Array.from({ length: restTiles[tier] }, (_, position) => (
            <span
              key={`rest-${tier}-${position}`}
              className={TILE_CLASS}
              style={tileStyle(tier, position)}
            >
              <span className="flex-1 rounded-md bg-muted-foreground/45" />
            </span>
          ))
        )}
        {tiles.map((tile, i) => {
          const below = tiles
            .slice(0, i)
            .filter((other) => other.tier === tile.tier).length;
          return (
            <span
              key={tile.id}
              data-testid="digest-tile"
              data-tier={tile.tier}
              data-tone={tile.tone}
              className={TILE_CLASS}
              style={tileStyle(tile.tier, restTiles[tile.tier] + below)}
            >
              <span
                className={cn(
                  "flex flex-1 items-center justify-center rounded-md text-xs font-semibold transition-colors duration-300 motion-reduce:transition-none",
                  DIGEST_TONE_CLASS[tile.tone]
                )}
              >
                <span className={cn(isCompact && "hidden lg:inline")}>
                  {tile.number}
                </span>
              </span>
            </span>
          );
        })}
      </div>
      <div
        aria-hidden="true"
        className={cn("mt-2 grid grid-cols-5", isCompact && "hidden lg:grid")}
      >
        {TIERS.map((tier) => (
          <span key={tier} className="flex flex-col items-center">
            <span className="text-xs text-muted-foreground">
              {DIGEST_TIER_LABELS[tier]}
            </span>
            <span className="text-sm font-semibold tabular-nums">
              {counts[tier]}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
