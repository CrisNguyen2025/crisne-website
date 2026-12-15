import type { NewsItem, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveCompactSummary } from "@/lib/provenance/integrate";
import {
  mergeIdeStageIntoSummaryMeta,
  parseNewsSummaryMeta,
  type UpdateNewsItemRequest,
} from "./schemas";
import { DISMISSED_PURGE_DAYS } from "./purge-constants";

const DAY = 86_400_000;
const retention = DISMISSED_PURGE_DAYS * DAY;
type Tx = Prisma.TransactionClient;

export class NewsConflict extends Error {}
export type WriteOptions = {
  versions?: Record<string, number>;
  publication?: "keep" | "revoke";
  undoIds?: string[];
};

export function expiringBy(date: Date): Prisma.NewsItemWhereInput {
  const cutoff = new Date(date.getTime() - retention);
  return {
    reviewStatus: "dismissed",
    OR: [
      { purgeAfter: { lte: date } },
      { purgeAfter: null, dismissedAt: { lte: cutoff } },
      { purgeAfter: null, dismissedAt: null, updatedAt: { lte: cutoff } },
    ],
  };
}

export function assertVersion(row: NewsItem, options: WriteOptions) {
  if (options.versions && options.versions[row.id] !== row.triageVersion)
    throw new NewsConflict("Bài đã thay đổi. Hãy tải lại danh sách.");
}

async function handlePublications(tx: Tx, ids: string[], choice: WriteOptions["publication"]) {
  if (!ids.length || choice === "keep") return;
  const where = { newsItemId: { in: ids } };
  if (choice === "revoke") await tx.publication.deleteMany({ where });
  else if (await tx.publication.count({ where }))
    throw new NewsConflict("Hãy chọn giữ hoặc thu hồi liên kết chia sẻ trước khi khôi phục.");
}

export async function recordDecisions(
  tx: Tx,
  items: Pick<NewsItem, "id" | "sourceId" | "isSaved" | "reviewStatus">[]
) {
  if (!items.length) return;
  const decidedAt = new Date();
  const data = items
    .filter((row) => row.isSaved || row.reviewStatus === "dismissed")
    .map((row) => ({
      itemId: row.id,
      sourceId: row.sourceId,
      dismissed: row.reviewStatus === "dismissed",
      decidedAt,
    }));
  await tx.newsDecision.deleteMany({ where: { itemId: { in: items.map((row) => row.id) } } });
  if (data.length) await tx.newsDecision.createMany({ data });
}

async function snapshot(tx: Tx, rows: NewsItem[], ids: string[]) {
  const decisions = await tx.newsDecision.findMany({
    where: { itemId: { in: rows.map((row) => row.id) } },
  });
  const byItem = new Map(decisions.map((d) => [d.itemId, d]));
  const expiresAt = new Date(Date.now() + 60_000);
  const data = rows.map((row) => {
    const {
      id,
      archivedAt,
      dismissedAt,
      purgeAfter,
      pinned,
      remindAt,
      reviewStatus,
      isSaved,
      compactSummary,
    } = row;
    const state = {
      archivedAt,
      dismissedAt,
      purgeAfter,
      pinned,
      remindAt,
      reviewStatus,
      isSaved,
      compactSummary,
      stage: parseNewsSummaryMeta(row.summaryMeta)?.ideStage ?? null,
      decision: byItem.get(id),
    };
    const key = crypto.randomUUID();
    ids.push(key);
    return {
      id: key,
      itemId: id,
      version: row.triageVersion + 1,
      snapshot: JSON.stringify(state),
      expiresAt,
    };
  });
  if (data.length) await tx.newsUndo.createMany({ data });
}

function transitionData(
  row: NewsItem,
  input: UpdateNewsItemRequest,
  data: Prisma.NewsItemUpdateInput
) {
  if (input.reviewStatus === "dismissed") {
    data.isSaved = false;
    data.archivedAt = null;
    data.purgeAfter = new Date(new Date(data.dismissedAt as Date).getTime() + retention);
  } else {
    data.purgeAfter = null;
    if (input.isArchived && input.compactSummary === undefined)
      data.compactSummary = resolveCompactSummary(row.compactSummary, row.tldr, row.title);
  }
  if (data.archivedAt === null) {
    data.pinned = false;
    data.remindAt = null;
  }
  return { ...data, triageVersion: { increment: 1 } };
}

export async function writeTransitions(
  tx: Tx,
  rows: NewsItem[],
  input: UpdateNewsItemRequest,
  build: (row: NewsItem) => Prisma.NewsItemUpdateInput,
  options: WriteOptions
) {
  rows.forEach((row) => assertVersion(row, options));
  const changes = rows.filter(
    (row) => row.reviewStatus !== "dismissed" || input.reviewStatus !== "dismissed"
  );
  const restores = changes.filter((row) => row.reviewStatus === "dismissed").map((row) => row.id);
  if (restores.length && !input.reviewStatus && !input.ideStage)
    throw new NewsConflict("Chọn đích khôi phục bài.");
  await handlePublications(tx, restores, options.publication);
  if (options.undoIds) await snapshot(tx, changes, options.undoIds);
  const results = await Promise.all(
    changes.map((row) =>
      tx.newsItem.update({
        where: { id: row.id, triageVersion: row.triageVersion },
        data: transitionData(row, input, build(row)),
      })
    )
  );
  await recordDecisions(
    tx,
    results.filter(
      (row, i) =>
        row.isSaved !== changes[i].isSaved ||
        (row.reviewStatus === "dismissed") !== (changes[i].reviewStatus === "dismissed")
    )
  );
  return results;
}

export async function undoNews(ids: string[]) {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.newsUndo.findMany({
        where: { id: { in: ids }, expiresAt: { gt: new Date() } },
      });
      if (rows.length !== ids.length) throw new NewsConflict("Đã hết thời gian hoàn tác.");
      const itemIds = rows.map((row) => row.itemId);
      const items = await tx.newsItem.findMany({
        where: { id: { in: itemIds } },
        select: { id: true, triageVersion: true, summaryMeta: true },
      });
      const currentById = new Map(items.map((item) => [item.id, item]));
      const restored = rows.map((undo) => {
        const current = currentById.get(undo.itemId);
        if (!current || current.triageVersion !== undo.version)
          throw new NewsConflict("Bài đã thay đổi.");
        const { decision, stage, ...state } = JSON.parse(undo.snapshot);
        return {
          decision,
          where: { id: current.id, triageVersion: undo.version },
          data: {
            ...state,
            summaryMeta: mergeIdeStageIntoSummaryMeta(current.summaryMeta, stage),
            triageVersion: { increment: 1 },
          },
        };
      });
      await Promise.all(restored.map(({ where, data }) => tx.newsItem.update({ where, data })));
      await tx.newsDecision.deleteMany({ where: { itemId: { in: itemIds } } });
      const decisions = restored.flatMap((row) => (row.decision ? [row.decision] : []));
      if (decisions.length) await tx.newsDecision.createMany({ data: decisions });
      await tx.newsUndo.deleteMany({ where: { id: { in: ids } } });
      return { affectedCount: rows.length };
    },
    { timeout: 15000 }
  );
}

export function extendedDeadline(item: NewsItem) {
  const deadline =
    item.purgeAfter?.getTime() ?? (item.dismissedAt ?? item.updatedAt).getTime() + retention;
  return new Date(Math.max(Date.now(), deadline) + retention);
}
