import { prisma } from "@/lib/prisma";
import {
  type CronSyncSourceResult,
  type NewsSourceScanDto,
  type NewsSourceScanTrigger,
  parseNewsSourceScanItems,
  serializeNewsSourceScan,
} from "./schemas";

/** Scan rows kept per NewsSource; older rows are deleted after each sync. */
export const NEWS_SOURCE_SCAN_HISTORY_LIMIT = 20;
const MAX_RECORDED_SCAN_ITEMS = 30;

/** Stores one history row per synced source, then trims each source to the latest rows. */
export async function recordNewsSourceScans(
  results: CronSyncSourceResult[],
  trigger: NewsSourceScanTrigger
): Promise<void> {
  if (results.length === 0) return;

  await prisma.newsSourceScan.createMany({
    data: results.map((result) => ({
      sourceId: result.sourceId,
      trigger,
      queued: result.queued,
      duplicates: result.duplicates,
      skippedErrors: result.skippedErrors,
      notModified: Boolean(result.notModified),
      error: result.error,
      itemsJson: JSON.stringify((result.queuedItems ?? []).slice(0, MAX_RECORDED_SCAN_ITEMS)),
    })),
  });

  const sourceIds = Array.from(new Set(results.map((result) => result.sourceId)));
  if (sourceIds.length === 0) return;

  const rows = await prisma.newsSourceScan.findMany({
    where: { sourceId: { in: sourceIds } },
    orderBy: { createdAt: "desc" },
    select: { id: true, sourceId: true },
  });
  const counts = new Map<string, number>();
  const staleIds: string[] = [];
  for (const row of rows) {
    const count = (counts.get(row.sourceId) ?? 0) + 1;
    counts.set(row.sourceId, count);
    if (count > NEWS_SOURCE_SCAN_HISTORY_LIMIT) {
      staleIds.push(row.id);
    }
  }
  if (staleIds.length > 0) {
    await prisma.newsSourceScan.deleteMany({
      where: { id: { in: staleIds } },
    });
  }
}

/** Latest scans of one source, newest first, with live titles hydrated from existing NewsItems. */
export async function listNewsSourceScans(sourceId: string): Promise<NewsSourceScanDto[]> {
  const rows = await prisma.newsSourceScan.findMany({
    where: { sourceId },
    orderBy: { createdAt: "desc" },
    take: NEWS_SOURCE_SCAN_HISTORY_LIMIT,
  });

  const itemIds = Array.from(
    new Set(
      rows
        .flatMap((row) => parseNewsSourceScanItems(row.itemsJson))
        .map((item) => item.id)
        .filter(Boolean)
    )
  );
  const liveTitles = new Map<string, string>();
  if (itemIds.length > 0) {
    const existingItems = await prisma.newsItem.findMany({
      where: { id: { in: itemIds } },
      select: { id: true, title: true },
    });
    for (const item of existingItems) {
      liveTitles.set(item.id, item.title);
    }
  }

  return rows.map((row) => serializeNewsSourceScan(row, liveTitles));
}
