import { prisma } from "@/lib/prisma";
import { parseFeedParams } from "./feed-params";
import { assertVersion, extendedDeadline, NewsConflict, undoNews } from "./lifecycle";
import type { LifecycleRequest, LifecycleResponse, SourceStat } from "./lifecycle-contract";
import { moveNews, previewDismissed } from "./queries";
import { deleteNewsRows } from "./purge";

const day = 86400000;

async function insights() {
  const [sources, decisions, blocks] = await Promise.all([
    prisma.newsSource.findMany({
      where: { enabled: true },
      select: { id: true, name: true, fetchIntervalDays: true, pausedUntil: true },
    }),
    prisma.newsDecision.groupBy({
      by: ["sourceId", "dismissed", "reason"],
      where: { sourceId: { not: null }, decidedAt: { gt: new Date(Date.now() - 30 * day) } },
      _count: true,
    }),
    prisma.newsBlockedUrl.findMany(),
  ]);
  const stats = new Map<string, SourceStat>();
  for (const source of sources)
    stats.set(source.id, {
      id: source.id,
      name: source.name,
      total: 0,
      suggestLowerFrequency: false,
      dismissed: 0,
      reasons: {},
      interval: source.fetchIntervalDays,
      pausedUntil:
        source.pausedUntil && source.pausedUntil.getTime() > Date.now()
          ? source.pausedUntil.toISOString()
          : null,
    });
  for (const entry of decisions) {
    const stat = stats.get(entry.sourceId ?? "");
    if (!stat) continue;
    stat.total += entry._count;
    if (entry.dismissed) stat.dismissed += entry._count;
    if (entry.reason) stat.reasons[entry.reason] = entry._count;
  }
  return {
    affectedCount: 0,
    sources: Array.from(stats.values(), (stat) => ({
      ...stat,
      suggestLowerFrequency: stat.total >= 20 && stat.dismissed / stat.total >= 0.8,
    })).sort((a, b) => b.dismissed - a.dismissed),
    blocked: blocks.map((b) => b.canonicalUrl),
  };
}

async function extend(request: Extract<LifecycleRequest, { action: "extend" }>) {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.newsItem.findMany({
        where: { id: { in: request.ids }, reviewStatus: "dismissed" },
      });
      if (rows.length !== new Set(request.ids).size)
        throw new NewsConflict("Bài đã rời Đã bỏ qua.");
      await Promise.all(
        rows.map((row) => {
          assertVersion(row, request);
          return tx.newsItem.update({
            where: { id: row.id, triageVersion: row.triageVersion },
            data: {
              dismissedAt: row.dismissedAt ?? row.updatedAt,
              purgeAfter: extendedDeadline(row),
              triageVersion: { increment: 1 },
            },
          });
        })
      );
      return { affectedCount: rows.length };
    },
    { timeout: 15000 }
  );
}

async function manageSource({ id, change }: Extract<LifecycleRequest, { action: "source" }>) {
  const data = {
    pause: { pausedUntil: new Date(Date.now() + 7 * day) },
    resume: { pausedUntil: null },
    daily: { fetchIntervalDays: 1, nextFetchAt: null },
    three: { fetchIntervalDays: 3, nextFetchAt: null },
    weekly: { fetchIntervalDays: 7, nextFetchAt: null },
  }[change];
  const result = await prisma.newsSource.updateMany({ where: { id, enabled: true }, data });
  return { affectedCount: result.count };
}

async function setReason({ id, reason }: Extract<LifecycleRequest, { action: "reason" }>) {
  return prisma.$transaction(async (tx) => {
    const item = await tx.newsItem.findUnique({ where: { id, reviewStatus: "dismissed" } });
    if (!item) throw new NewsConflict("Bài đã rời Đã bỏ qua.");
    await tx.newsDecision.upsert({
      where: { itemId: id },
      update: { reason },
      create: {
        itemId: id,
        sourceId: item.sourceId,
        dismissed: true,
        reason,
        decidedAt: item.dismissedAt ?? item.updatedAt,
      },
    });
    return { affectedCount: 1 };
  });
}

export async function manageNews(request: LifecycleRequest): Promise<LifecycleResponse> {
  switch (request.action) {
    case "undo":
      return undoNews(request.ids);
    case "move": {
      const undoIds: string[] = [];
      const result = await moveNews(
        request.ids,
        {
          reviewStatus: "published",
          isSaved: request.destination !== "inbox",
          isArchived: request.destination === "archive",
        },
        { ...request, undoIds }
      );
      return { ...result, undoIds };
    }
    case "extend":
      return extend(request);
    case "preview": {
      const params = parseFeedParams(new URLSearchParams(request.filter));
      const targets = await previewDismissed(params, request.ids);
      return { affectedCount: targets.length, targets };
    }
    case "delete":
      return { affectedCount: (await deleteNewsRows(request.targets)).purgedCount };
    case "insights":
      return insights();
    case "source":
      return manageSource(request);
    case "reason":
      return setReason(request);
    case "block": {
      const { canonicalUrl } = await prisma.newsItem.findUniqueOrThrow({
        where: { id: request.id, reviewStatus: "dismissed" },
      });
      if (request.blocked)
        await prisma.newsBlockedUrl.upsert({
          where: { canonicalUrl },
          create: { canonicalUrl },
          update: {},
        });
      else await prisma.newsBlockedUrl.deleteMany({ where: { canonicalUrl } });
      return { affectedCount: 1 };
    }
    case "unblock": {
      const result = await prisma.newsBlockedUrl.deleteMany({
        where: { canonicalUrl: request.url },
      });
      return { affectedCount: result.count };
    }
    case "pin":
    case "remind": {
      const data =
        request.action === "pin"
          ? { pinned: request.pinned }
          : { remindAt: request.days ? new Date(Date.now() + request.days * day) : null };
      const result = await prisma.newsItem.updateMany({
        where: {
          id: request.id,
          isSaved: true,
          archivedAt: { not: null },
          reviewStatus: { not: "dismissed" },
        },
        data: { ...data, triageVersion: { increment: 1 } },
      });
      if (!result.count) throw new NewsConflict("Bài đã rời Lưu trữ.");
      return { affectedCount: result.count };
    }
  }
}
