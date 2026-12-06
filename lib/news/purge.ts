import { prisma } from "@/lib/prisma";
import { deleteNewsPrivateSnapshots } from "@/lib/r2-private";
import { DISMISSED_PURGE_DAYS, DISMISSED_TOMBSTONE_DAYS } from "./purge-constants";

export { DISMISSED_PURGE_DAYS, DISMISSED_TOMBSTONE_DAYS };
const PURGE_BATCH_LIMIT = 500;
const DAY_MS = 86_400_000;

export interface PurgeDismissedResult {
  purgedCount: number;
  tombstoneCount: number;
}

/**
 * Deletes dismissed NewsItems older than 14 days (using `dismissedAt`, falling back to `updatedAt`
 * for pre-migration rows). Cron-origin URLs leave a 90-day tombstone so RSS sync won't re-queue them.
 */
export async function purgeExpiredDismissedNewsItems(
  now = new Date()
): Promise<PurgeDismissedResult> {
  const cutoff = new Date(now.getTime() - DISMISSED_PURGE_DAYS * DAY_MS);
  const expired = await prisma.newsItem.findMany({
    where: {
      reviewStatus: "dismissed",
      OR: [
        { dismissedAt: { lte: cutoff } },
        { dismissedAt: null, updatedAt: { lte: cutoff } },
      ],
    },
    select: {
      id: true,
      canonicalUrl: true,
      sourceId: true,
      origin: true,
    },
    take: PURGE_BATCH_LIMIT,
  });

  if (expired.length === 0) {
    await prisma.newsDismissedTombstone.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    return { purgedCount: 0, tombstoneCount: 0 };
  }

  const tombstoneExpiresAt = new Date(now.getTime() + DISMISSED_TOMBSTONE_DAYS * DAY_MS);
  const cronMap = new Map<string, string | null>();
  for (const row of expired) {
    if (row.origin === "cron") {
      cronMap.set(row.canonicalUrl, row.sourceId);
    }
  }
  const cronUrls = Array.from(cronMap.keys());
  const expiredIds = expired.map((row) => row.id);

  const referencedProvenance = await prisma.knowledgeProvenance.findMany({
    where: { newsItemId: { in: expiredIds } },
    select: { newsItemId: true },
  });
  const preservedItemIds = new Set(
    referencedProvenance
      .map((row) => row.newsItemId)
      .filter((id): id is string => typeof id === "string" && id.length > 0)
  );
  const deletableSnapshotItemIds = expiredIds.filter((id) => !preservedItemIds.has(id));

  await prisma.$transaction(async (tx) => {
    if (cronUrls.length > 0) {
      await tx.newsDismissedTombstone.deleteMany({
        where: { canonicalUrl: { in: cronUrls } },
      });
      await tx.newsDismissedTombstone.createMany({
        data: cronUrls.map((canonicalUrl) => ({
          canonicalUrl,
          sourceId: cronMap.get(canonicalUrl) ?? null,
          expiresAt: tombstoneExpiresAt,
        })),
      });
    }

    await tx.newsItem.deleteMany({
      where: { id: { in: expiredIds } },
    });

    await tx.newsDismissedTombstone.deleteMany({
      where: { expiresAt: { lte: now } },
    });
  });

  if (deletableSnapshotItemIds.length > 0) {
    await deleteNewsPrivateSnapshots(deletableSnapshotItemIds);
  }

  return {
    purgedCount: expiredIds.length,
    tombstoneCount: cronUrls.length,
  };
}
