"use server";

import { z } from "zod";
import { getDigestOwnerKey } from "./auth";
import {
  loadDigestOverview,
  reconcileDigestLessons,
} from "@/lib/roadmap/digest-queries";
import {
  recordDigestReview,
  undoDigestReview,
  type DigestReviewResult,
} from "@/lib/roadmap/digest-review.server";
import { FSRS_REVIEW_OUTCOMES } from "@/lib/roadmap/fsrs";
import { DIGEST_FACETS } from "@/lib/roadmap/digest-facets";
import {
  DIGEST_MAX_EXCLUDE_IDS,
  DIGEST_REVIEW_FETCH_LIMIT,
  type DigestOverview,
  type DigestPendingReview,
  type DigestReconcileSkipped,
  type DigestReviewItem,
  type DigestReviewRecord,
} from "@/lib/roadmap/digest-types";

const LoadDigestInputSchema = z.object({
  excludeIds: z
    .array(z.string().trim().min(1).max(128))
    .max(DIGEST_MAX_EXCLUDE_IDS)
    .optional(),
  topicSlug: z.string().trim().max(128).optional(),
});

const LessonIdSchema = z.string().trim().min(1).max(128);
const FacetSchema = z.enum(DIGEST_FACETS).nullable();
const TimestampSchema = z.string().datetime({ offset: true }).nullable();

const ScheduleMarksSchema = z.object({
  nextReviewAt: TimestampSchema,
  statusUpdatedAt: TimestampSchema,
});

const ScheduleSchema = ScheduleMarksSchema.extend({
  reviewIntervalDays: z.number().min(0).max(3650).nullable(),
  easeScore: z.number().min(0).max(10).nullable(),
  reviewFacet: z.string().max(32).nullable(),
});

const RecordReviewInputSchema = z.object({
  lessonId: LessonIdSchema,
  facet: FacetSchema,
  outcome: z.enum(FSRS_REVIEW_OUTCOMES),
  reviewedAt: z.string().datetime(),
  expected: ScheduleMarksSchema,
});

const UndoReviewInputSchema = z.object({
  lessonId: LessonIdSchema,
  before: ScheduleSchema,
  after: ScheduleMarksSchema,
});

const ReconcileDigestInputSchema = z.object({
  facets: z.record(z.string().max(128), FacetSchema).optional(),
  recordedIds: z
    .array(LessonIdSchema)
    .max(DIGEST_REVIEW_FETCH_LIMIT)
    .optional(),
  pins: z.record(z.string().max(128), z.string().max(64)).optional(),
  ids: z
    .array(z.string().trim().min(1).max(128))
    .max(DIGEST_REVIEW_FETCH_LIMIT),
  topicSlug: z.string().trim().max(128).optional(),
  startedAt: z.string().trim().max(64).optional(),
});

export type LoadDigestOverviewResult =
  | { ok: true; ownerKey: string; overview: DigestOverview }
  | { ok: false; unauthorized: true }
  | { ok: false; unauthorized: false; error: string };

export type ReconcileDigestSessionResult =
  | {
      ok: true;
      ownerKey: string;
      items: DigestReviewItem[];
      skipped: DigestReconcileSkipped;
    }
  | { ok: false; unauthorized: true }
  | { ok: false; unauthorized: false; error: string };

export async function loadDigestOverviewAction(input: {
  excludeIds?: string[];
  topicSlug?: string;
}): Promise<LoadDigestOverviewResult> {
  const ownerKey = await getDigestOwnerKey();
  if (!ownerKey) {
    return { ok: false, unauthorized: true };
  }

  const parsed = LoadDigestInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      unauthorized: false,
      error: "Tham số Topic không hợp lệ.",
    };
  }

  try {
    const overview = await loadDigestOverview({
      excludeIds: parsed.data.excludeIds,
      topicSlug: parsed.data.topicSlug || undefined,
    });
    return { ok: true, ownerKey, overview };
  } catch (error) {
    console.error("[Digest action loadDigestOverviewAction] Error:", error);
    return {
      ok: false,
      unauthorized: false,
      error: "Không thể tải danh sách ôn tập.",
    };
  }
}

export type SaveDigestReviewResult =
  | { ok: true; ownerKey: string; result: DigestReviewResult }
  | { ok: false; unauthorized: true }
  | { ok: false; unauthorized: false; error: string };

async function saveReview<S extends z.ZodTypeAny>(
  schema: S,
  input: unknown,
  save: (data: z.infer<S>) => Promise<DigestReviewResult>
): Promise<SaveDigestReviewResult> {
  const ownerKey = await getDigestOwnerKey();
  if (!ownerKey) return { ok: false, unauthorized: true };
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      unauthorized: false,
      error: "Dữ liệu lượt ôn không hợp lệ.",
    };
  }
  try {
    return { ok: true, ownerKey, result: await save(parsed.data) };
  } catch (error) {
    console.error("[Digest action saveReview] Error:", error);
    return {
      ok: false,
      unauthorized: false,
      error: "Chưa lưu được lịch ôn. Thử lại.",
    };
  }
}

export async function recordDigestReviewAction({
  before,
  ...review
}: DigestPendingReview): Promise<SaveDigestReviewResult> {
  return saveReview(
    RecordReviewInputSchema,
    { ...review, expected: before },
    (data) => recordDigestReview(data)
  );
}

export async function undoDigestReviewAction(
  input: { lessonId: string } & Pick<DigestReviewRecord, "before" | "after">
): Promise<SaveDigestReviewResult> {
  return saveReview(UndoReviewInputSchema, input, undoDigestReview);
}

export async function reconcileDigestSessionAction(input: {
  facets?: Record<string, string | null>;
  recordedIds?: string[];
  pins?: Record<string, string>;
  ids: string[];
  topicSlug?: string;
  startedAt?: string;
}): Promise<ReconcileDigestSessionResult> {
  const ownerKey = await getDigestOwnerKey();
  if (!ownerKey) {
    return { ok: false, unauthorized: true };
  }

  const parsed = ReconcileDigestInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      unauthorized: false,
      error: "Dữ liệu phiên ôn không hợp lệ.",
    };
  }

  try {
    const { items, skipped } = await reconcileDigestLessons({
      ids: parsed.data.ids,
      pins: parsed.data.pins,
      facets: parsed.data.facets,
      recordedIds: parsed.data.recordedIds,
      topicSlug: parsed.data.topicSlug || undefined,
      startedAt: parsed.data.startedAt,
    });
    return { ok: true, ownerKey, items, skipped };
  } catch (error) {
    console.error("[Digest action reconcileDigestSessionAction] Error:", error);
    return {
      ok: false,
      unauthorized: false,
      error: "Không thể kiểm tra lại phiên ôn.",
    };
  }
}
