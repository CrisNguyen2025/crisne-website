"use server";

import { z } from "zod";
import { getDigestOwnerKey } from "./auth";
import {
  loadDigestOverview,
  reconcileDigestLessons,
} from "@/lib/roadmap/digest-queries";
import {
  DIGEST_MAX_EXCLUDE_IDS,
  DIGEST_REVIEW_FETCH_LIMIT,
  type DigestOverview,
  type DigestReconcileSkipped,
  type DigestReviewItem,
} from "@/lib/roadmap/digest-types";

const LoadDigestInputSchema = z.object({
  excludeIds: z
    .array(z.string().trim().min(1).max(128))
    .max(DIGEST_MAX_EXCLUDE_IDS)
    .optional(),
  topicSlug: z.string().trim().max(128).optional(),
});

const ReconcileDigestInputSchema = z.object({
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

export async function reconcileDigestSessionAction(input: {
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
