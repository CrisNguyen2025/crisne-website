import { prisma } from "@/lib/prisma";
import { extractDigestFacets } from "./digest-content";
import { isDigestFacet, nextReviewFacet } from "./digest-facets";
import { parseUtcMs } from "./digest-order";
import { toDigestSchedule } from "./digest-queries";
import type {
  DigestFacet,
  DigestReviewOutcome,
  DigestSchedule,
} from "./digest-types";
import { computeFsrsNextReview } from "./fsrs";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_SKEW_MS = 5 * 60 * 1000;

const SCHEDULE_SELECT = {
  status: true,
  reviewIntervalDays: true,
  easeScore: true,
  nextReviewAt: true,
  statusUpdatedAt: true,
  reviewFacet: true,
} as const;

type ScheduleMarks = Pick<DigestSchedule, "nextReviewAt" | "statusUpdatedAt">;

export type DigestReviewResult =
  | { kind: "ok"; schedule: DigestSchedule }
  | { kind: "conflict"; schedule: DigestSchedule }
  | { kind: "unavailable" }
  | { kind: "invalid_time" };

// So bằng mili giây: Python và Prisma ghi cùng một mốc với định dạng ISO khác nhau
function sameMarks(a: ScheduleMarks, b: ScheduleMarks): boolean {
  return (
    parseUtcMs(a.nextReviewAt) === parseUtcMs(b.nextReviewAt) &&
    parseUtcMs(a.statusUpdatedAt) === parseUtcMs(b.statusUpdatedAt)
  );
}

function toDate(value: string | null): Date | null {
  return value ? new Date(value) : null;
}

/**
 * Ghi một lần ôn từ /digest (ADR-0036). `reviewedAt` do client tạo một lần cho mỗi lần chấm
 * và được ghi vào `statusUpdatedAt`, nên gửi lại cùng giá trị không giãn lịch lần hai.
 */
export async function recordDigestReview(
  input: {
    lessonId: string;
    facet: DigestFacet | null;
    outcome: DigestReviewOutcome;
    reviewedAt: string;
    expected: ScheduleMarks;
  },
  now = new Date()
): Promise<DigestReviewResult> {
  const reviewedAt = new Date(input.reviewedAt);
  const age = now.getTime() - reviewedAt.getTime();
  if (!(age <= MAX_AGE_MS && age >= -MAX_SKEW_MS))
    return { kind: "invalid_time" };

  return prisma.$transaction(async (tx) => {
    const row = await tx.roadmapItem.findUnique({
      where: { id: input.lessonId },
      select: { ...SCHEDULE_SELECT, title: true, content: true },
    });
    if (!row || row.status !== "known") return { kind: "unavailable" };
    const current = toDigestSchedule(row);
    if (row.statusUpdatedAt?.getTime() === reviewedAt.getTime())
      return { kind: "ok", schedule: current };
    if (!sameMarks(current, input.expected))
      return { kind: "conflict", schedule: current };

    const next = computeFsrsNextReview({
      intervalDays: row.reviewIntervalDays,
      easeScore: row.easeScore,
      outcome: input.outcome,
      now: reviewedAt,
    });
    const available = extractDigestFacets(row.content, row.title)
      .map((f) => f.prompt.facet)
      .filter(isDigestFacet);
    const updated = await tx.roadmapItem.update({
      where: { id: input.lessonId },
      data: {
        ...next,
        statusUpdatedAt: reviewedAt,
        reviewFacet: nextReviewFacet(available, input.facet, input.outcome),
      },
      select: SCHEDULE_SELECT,
    });
    return { kind: "ok", schedule: toDigestSchedule(updated) };
  });
}

/** Trả lại lịch cũ, chỉ khi lịch hiện tại đúng là lần `/digest` vừa ghi. */
export async function undoDigestReview(input: {
  lessonId: string;
  before: DigestSchedule;
  after: ScheduleMarks;
}): Promise<DigestReviewResult> {
  return prisma.$transaction(async (tx) => {
    const row = await tx.roadmapItem.findUnique({
      where: { id: input.lessonId },
      select: SCHEDULE_SELECT,
    });
    if (!row) return { kind: "unavailable" };
    const current = toDigestSchedule(row);
    if (sameMarks(current, input.before))
      return { kind: "ok", schedule: current };
    if (!sameMarks(current, input.after))
      return { kind: "conflict", schedule: current };
    const restored = await tx.roadmapItem.update({
      where: { id: input.lessonId },
      data: {
        reviewIntervalDays: input.before.reviewIntervalDays,
        easeScore: input.before.easeScore,
        nextReviewAt: toDate(input.before.nextReviewAt),
        statusUpdatedAt: toDate(input.before.statusUpdatedAt),
        reviewFacet: input.before.reviewFacet,
      },
      select: SCHEDULE_SELECT,
    });
    return { kind: "ok", schedule: toDigestSchedule(restored) };
  });
}
