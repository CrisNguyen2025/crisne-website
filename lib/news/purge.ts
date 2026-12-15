import { prisma } from "@/lib/prisma";
import { deleteNewsPrivateSnapshots } from "@/lib/r2-private";
import { DISMISSED_TOMBSTONE_DAYS } from "./purge-constants";
import { expiringBy, NewsConflict } from "./lifecycle";

const DAY_MS = 86_400_000;

export interface PurgeDismissedResult {
  purgedCount: number;
  tombstoneCount: number;
}

export type DeleteTarget = {
  id: string;
  version?: number;
  updatedAt?: string;
  published?: boolean;
  references?: number;
};

// Read, revalidate and delete in one transaction. R2 cleanup only follows a committed deletion.
export async function deleteNewsRows(targets?: DeleteTarget[], now = new Date()) {
  const result = await prisma.$transaction(
    async (tx) => {
      if (!targets) {
        await tx.newsUndo.deleteMany({ where: { expiresAt: { lte: now } } });
        await tx.newsDecision.deleteMany({
          where: { decidedAt: { lte: new Date(now.getTime() - 30 * DAY_MS) } },
        });
        await tx.newsDismissedTombstone.deleteMany({ where: { expiresAt: { lte: now } } });
      }
      const rows = await tx.newsItem.findMany({
        where: targets ? { id: { in: targets.map((t) => t.id) } } : expiringBy(now),
        select: {
          id: true,
          origin: true,
          canonicalUrl: true,
          sourceId: true,
          triageVersion: true,
          updatedAt: true,
          reviewStatus: true,
          publication: { select: { id: true } },
          _count: { select: { provenances: true } },
        },
        take: 500,
      });
      const expected = new Map(targets?.map((t) => [t.id, t]));
      const eligible = rows.filter((row) => {
        const target = expected.get(row.id);
        return (
          !target?.updatedAt ||
          (row.reviewStatus === "dismissed" &&
            row.triageVersion === target.version &&
            row.updatedAt.toISOString() === target.updatedAt &&
            Boolean(row.publication) === target.published &&
            row._count.provenances === target.references)
        );
      });
      const ids = eligible.map((row) => row.id);
      const cron = eligible.filter((row) => !targets && row.origin === "cron");
      if (cron.length) {
        await tx.newsDismissedTombstone.deleteMany({
          where: { canonicalUrl: { in: cron.map((row) => row.canonicalUrl) } },
        });
        await tx.newsDismissedTombstone.createMany({
          data: cron.map(({ canonicalUrl, sourceId }) => ({
            canonicalUrl,
            sourceId,
            expiresAt: new Date(now.getTime() + DISMISSED_TOMBSTONE_DAYS * DAY_MS),
          })),
        });
      }
      if (ids.length) {
        await tx.newsUndo.deleteMany({ where: { itemId: { in: ids } } });
        const deleted = await tx.newsItem.deleteMany({
          where: { id: { in: ids }, ...(!targets ? expiringBy(now) : {}) },
        });
        if (deleted.count !== ids.length) throw new NewsConflict("Danh sách đã thay đổi.");
      }
      return {
        purgedCount: ids.length,
        tombstoneCount: cron.length,
        cleanup: eligible.filter((row) => !row._count.provenances).map((row) => row.id),
      };
    },
    { timeout: 15000 }
  );
  if (result.cleanup.length) await deleteNewsPrivateSnapshots(result.cleanup);
  return { purgedCount: result.purgedCount, tombstoneCount: result.tombstoneCount };
}

export async function purgeExpiredDismissedNewsItems(
  now = new Date()
): Promise<PurgeDismissedResult> {
  return deleteNewsRows(undefined, now);
}
