import type { NewsItem, Prisma } from "@prisma/client";
import type { AgentCommand } from "@/packages/cgent-mcp/src/news-contract";
import { prisma } from "@/lib/prisma";
import { buildNewsSearchText, normalizeTitleForCompare } from "./dedupe";
import { NewsConflict } from "./lifecycle";
import {
  normalizeTagList,
  parseJsonStringArray,
  parseNewsSummaryMeta,
  serializeNewsSummaryMeta,
} from "./schemas";
import { notifyNewsWorker } from "./worker-trigger";

type Analysis = Extract<AgentCommand, { action: "analyze" }>["items"][number];

function requireCurrent(
  row: NewsItem | undefined,
  expected: string
): asserts row is NewsItem {
  if (
    !row ||
    row.updatedAt.toISOString() !== expected ||
    row.reviewStatus === "dismissed" ||
    row.origin !== "cron"
  ) {
    throw new NewsConflict(
      "Bài đã thay đổi hoặc không thuộc danh sách cron đang hoạt động. Đọc lại trước khi ghi."
    );
  }
}

async function saveAnalysis(
  tx: Prisma.TransactionClient,
  row: NewsItem,
  input: Analysis
) {
  if (row.ingestStatus === "ready" && !input.replaceReady) {
    throw new NewsConflict("Bài đã có phân tích. Cần xác nhận thay thế.");
  }
  const { title, tldr, whyItMatters, signalLevel, caveats, codeOrCommands } =
    input;
  const tags = normalizeTagList(
    [...parseJsonStringArray(row.tags), ...input.tags],
    8
  );
  const meta = { whyItMatters, signalLevel, caveats, codeOrCommands };
  const summary = { title, tldr, takeaways: JSON.stringify(input.takeaways) };
  const item = await tx.newsItem.update({
    where: { id: row.id, updatedAt: row.updatedAt },
    data: {
      ...summary,
      tags: JSON.stringify(tags),
      normalizedTitle: normalizeTitleForCompare(title),
      summaryMeta: serializeNewsSummaryMeta({
        ...meta,
        ideStage: parseNewsSummaryMeta(row.summaryMeta)?.ideStage,
      }),
      searchText: buildNewsSearchText({
        title,
        tldr,
        whyItMatters,
        caveats,
        tags,
        domain: row.domain,
        author: row.author,
        personalNote: row.personalNote,
      }),
      ingestStatus: "ready",
      extractionError: null,
      triageVersion: { increment: 1 },
    },
    select: { id: true, updatedAt: true, ingestStatus: true },
  });
  // Some ready items predate analysis history. Preserve their current text on first replacement.
  if (
    row.ingestStatus === "ready" &&
    !(await tx.newsItemAnalysis.findFirst({
      where: { newsItemId: row.id },
      select: { id: true },
    }))
  ) {
    await tx.newsItemAnalysis.create({
      data: {
        newsItemId: row.id,
        title: row.title,
        tldr: row.tldr,
        takeaways: row.takeaways,
        passType: "default",
        label: "Bản trước",
        extractionMethod: row.extractionMethod ?? "metadata_only",
        summaryMeta: row.summaryMeta,
        createdAt: row.updatedAt,
      },
    });
  }
  await tx.newsItemAnalysis.updateMany({
    where: { newsItemId: row.id, isActive: true },
    data: { isActive: false },
  });
  const run = await tx.newsItemAnalysis.create({
    data: {
      ...summary,
      newsItemId: row.id,
      passType: "default",
      label: "Coding Agent",
      extractionMethod: row.extractionMethod ?? "metadata_only",
      summaryMeta: serializeNewsSummaryMeta(meta),
      isActive: true,
    },
    select: { id: true },
  });
  return { ...item, analysisId: run.id };
}

export async function processAgentNews(command: AgentCommand) {
  const inputs = command.action === "extract" ? [command.item] : command.items;
  const ids = inputs.map((item) => item.newsItemId);
  if (new Set(ids).size !== ids.length)
    throw new NewsConflict("Trùng bài trong cùng lô.");
  const result = await prisma.$transaction(
    async (tx) => {
      const rows = await tx.newsItem.findMany({
        where: { id: { in: ids } },
        include: {
          jobs: {
            where: { status: { in: ["pending", "running"] } },
            select: { id: true },
            take: 1,
          },
        },
      });
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const input of inputs) {
        const row = byId.get(input.newsItemId);
        requireCurrent(row, input.expectedUpdatedAt);
        if (row.jobs.length)
          throw new NewsConflict(
            "Bài đang có tác vụ. Đợi hoàn tất rồi đọc lại."
          );
      }
      if (command.action === "extract") {
        const row = rows[0];
        if (row.extractedTextR2Key)
          return { id: row.id, snapshotAvailable: true };
        const job = await tx.ingestJob.create({
          data: {
            newsItemId: row.id,
            kind: "extract",
            stage: "queued",
            forceDeep: false,
          },
        });
        return { id: row.id, jobId: job.id };
      }
      const items = [];
      for (const input of command.items) {
        const row = byId.get(input.newsItemId);
        requireCurrent(row, input.expectedUpdatedAt);
        items.push(await saveAnalysis(tx, row, input));
      }
      return { items };
    },
    { timeout: 30000 }
  );
  if ("jobId" in result && result.jobId) notifyNewsWorker(result.jobId);
  return result;
}
