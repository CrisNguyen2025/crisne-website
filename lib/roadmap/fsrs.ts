export const FSRS_REVIEW_OUTCOMES = ["easy", "good", "hard", "lapse"] as const;
export type FsrsReviewOutcome = (typeof FSRS_REVIEW_OUTCOMES)[number];

const MIN_EASE = 1.3;
const MAX_EASE = 3.5;
const DEFAULT_EASE = 2.5;
const MAX_INTERVAL_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface FsrsReviewState {
  reviewIntervalDays: number;
  easeScore: number;
  nextReviewAt: Date;
}

/**
 * Pure FSRS-lite interval progression (ADR-0025) for Owner-only Active Recall scheduling.
 */
export function computeFsrsNextReview(params: {
  intervalDays?: number | null;
  easeScore?: number | null;
  outcome?: FsrsReviewOutcome;
  now?: Date;
}): FsrsReviewState {
  const outcome = params.outcome ?? "good";
  const now = params.now ?? new Date();
  const baseEase = Math.min(
    MAX_EASE,
    Math.max(MIN_EASE, Number.isFinite(params.easeScore) ? Number(params.easeScore) : DEFAULT_EASE)
  );
  const prevInterval =
    Number.isFinite(params.intervalDays) && Number(params.intervalDays) > 0
      ? Number(params.intervalDays)
      : 0;

  let nextEase: number;
  let nextInterval: number;

  if (outcome === "lapse") {
    nextEase = Math.max(MIN_EASE, Math.round((baseEase - 0.2) * 100) / 100);
    nextInterval = 1;
  } else if (outcome === "hard") {
    nextEase = Math.max(MIN_EASE, Math.round((baseEase - 0.05) * 100) / 100);
    nextInterval =
      prevInterval <= 0
        ? 1.5
        : Math.min(MAX_INTERVAL_DAYS, Math.round(Math.max(1, prevInterval * 1.25) * 10) / 10);
  } else if (outcome === "easy") {
    nextEase = Math.min(MAX_EASE, Math.round((baseEase + 0.15) * 100) / 100);
    nextInterval =
      prevInterval <= 0
        ? 4
        : Math.min(MAX_INTERVAL_DAYS, Math.round(prevInterval * nextEase * 1.15 * 10) / 10);
  } else {
    nextEase = Math.min(MAX_EASE, Math.round((baseEase + 0.1) * 100) / 100);
    nextInterval =
      prevInterval <= 0
        ? 3
        : Math.min(MAX_INTERVAL_DAYS, Math.round(prevInterval * nextEase * 10) / 10);
  }

  return {
    reviewIntervalDays: nextInterval,
    easeScore: nextEase,
    nextReviewAt: new Date(now.getTime() + nextInterval * DAY_MS),
  };
}
