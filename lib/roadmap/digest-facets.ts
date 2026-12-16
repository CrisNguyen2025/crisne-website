import type {
  DigestFacet,
  DigestReviewOutcome,
  DigestSchedule,
} from "./digest-types";
import { computeFsrsNextReview } from "./fsrs";
import { localCalendarDayDiff } from "./digest-order";

// Vòng hỏi của một Lesson (ADR-0036)
export const DIGEST_FACETS = [
  "overview",
  "mechanism",
  "practice",
  "limits",
] as const satisfies readonly DigestFacet[];

const FACET_LABELS: Record<DigestFacet, string> = {
  overview: "Tổng quan",
  mechanism: "Cơ chế",
  practice: "Ví dụ",
  limits: "Lưu ý",
};

export const DIGEST_TIER_LABELS = [
  "Chưa ôn",
  "Mới nhớ",
  "Quen",
  "Chắc",
  "Vững",
] as const;

export function isDigestFacet(value: unknown): value is DigestFacet {
  return DIGEST_FACETS.some((facet) => facet === value);
}

export function formatDigestFacet(facet: DigestFacet | null): string {
  return facet ? `Mục ${FACET_LABELS[facet]}` : "Nội dung chính";
}

function nextAvailable(
  available: readonly DigestFacet[],
  after: DigestFacet
): DigestFacet | null {
  const start = DIGEST_FACETS.indexOf(after);
  for (let step = 1; step <= DIGEST_FACETS.length; step += 1) {
    const candidate = DIGEST_FACETS[(start + step) % DIGEST_FACETS.length];
    if (available.includes(candidate)) return candidate;
  }
  return null;
}

/** Mặt sẽ hỏi bây giờ, từ giá trị đã lưu và các mặt bài đang có. */
export function resolveReviewFacet(
  available: readonly DigestFacet[],
  stored: string | null | undefined
): DigestFacet | null {
  if (isDigestFacet(stored)) {
    return available.includes(stored)
      ? stored
      : nextAvailable(available, stored);
  }
  return DIGEST_FACETS.find((facet) => available.includes(facet)) ?? null;
}

/** Mặt sẽ hỏi lần sau: quên thì giữ nguyên, nhớ thì sang mặt kế. */
export function nextReviewFacet(
  available: readonly DigestFacet[],
  asked: DigestFacet | null,
  outcome: DigestReviewOutcome
): DigestFacet | null {
  if (!asked || outcome === "lapse") return asked;
  return nextAvailable(available, asked);
}

/** Bậc nhớ 0..4, chỉ để hiển thị, không phải Lesson Status. */
export function digestTier(reviewIntervalDays: number | null): number {
  if (reviewIntervalDays === null) return 0;
  if (reviewIntervalDays < 7) return 1;
  if (reviewIntervalDays < 21) return 2;
  return reviewIntervalDays < 60 ? 3 : 4;
}

/** Lịch dự tính để hiện trước khi ghi. Server tính lại khi ghi. */
export function previewDigestSchedule(
  schedule: DigestSchedule,
  outcome: DigestReviewOutcome,
  now: Date
): { reviewIntervalDays: number; nextReviewAt: string } {
  const next = computeFsrsNextReview({
    intervalDays: schedule.reviewIntervalDays,
    easeScore: schedule.easeScore,
    outcome,
    now,
  });
  return {
    reviewIntervalDays: next.reviewIntervalDays,
    nextReviewAt: next.nextReviewAt.toISOString(),
  };
}

export function formatDigestNextReview(
  nextReviewAt: string | null,
  now: Date
): string {
  if (!nextReviewAt) return "";
  const date = new Date(nextReviewAt);
  const days = localCalendarDayDiff(now, date);
  if (days <= 0) return "hôm nay";
  if (days === 1) return "ngày mai";
  const pad = (value: number) => String(value).padStart(2, "0");
  const dayMonth = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
  const year = date.getFullYear();
  return year === now.getFullYear() ? dayMonth : `${dayMonth}/${year}`;
}
