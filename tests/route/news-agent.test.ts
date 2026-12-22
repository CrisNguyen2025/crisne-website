import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncNewsSourcesCron } from "@/lib/news/rss-fetcher";
import { POST } from "@/app/api/news/agent/route";
import {
  claimNextIngestJob,
  completeIngestJob,
  reingestNewsItem,
} from "@/lib/news/ingest";
import { queryNewsFeed, runBulkNewsAction } from "@/lib/news/queries";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/write-access", () => ({ requireWriteAccess: auth }));
vi.mock("@/lib/news/worker-trigger", () => ({ notifyNewsWorker: vi.fn() }));
function send(body: unknown) {
  return POST(
    new NextRequest("http://localhost/api/news/agent", {
      method: "POST",
      body: JSON.stringify(body),
    })
  );
}
async function seed(id: string, status = "partial", origin = "cron") {
  const url = "https://example.com/" + id;
  const item = await prisma.newsItem.create({
    data: {
      id,
      origin,
      platform: "article",
      title: "Sample source",
      domain: "example.com",
      sourceUrl: url,
      canonicalUrl: url,
      tldr: "Feed description",
      ingestStatus: status,
      extractionMethod: "metadata_only",
      personalNote: "note",
    },
  });
  return { newsItemId: id, expectedUpdatedAt: item.updatedAt.toISOString() };
}
const summary = {
  title: "Agent test",
  tldr: "Summary from source",
  takeaways: ["Source verified"],
  tags: ["testing"],
  signalLevel: "high",
};
describe("Agent news revision gateway", () => {
  beforeEach(async () => {
    auth.mockResolvedValue(null);
    await prisma.newsItem.deleteMany();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  it("checks Owner, validates input and excludes dismissed items", async () => {
    auth.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await send({})).status).toBe(401);
    expect((await send({ action: "analyze", items: [] })).status).toBe(400);
    await seed("gone", "partial", "share");
    const gone = await prisma.newsItem.update({
      where: { id: "gone" },
      data: { reviewStatus: "dismissed" },
    });
    const item = {
      newsItemId: "gone",
      expectedUpdatedAt: gone.updatedAt.toISOString(),
    };
    expect((await send({ action: "extract", item })).status).toBe(409);
  });
  it("replaces the short summary of a shared video only when confirmed and keeps it in history", async () => {
    const item = await seed("video", "ready", "share");
    const analyze = (replaceReady: boolean) =>
      send({ action: "analyze", items: [{ ...item, ...summary, replaceReady }] });
    expect((await analyze(false)).status).toBe(409);
    expect((await analyze(true)).status).toBe(200);
    const runs = await prisma.newsItemAnalysis.findMany({
      where: { newsItemId: "video" },
    });
    expect(runs.find((run) => run.isActive)?.label).toBe("Coding Agent");
    expect(runs.find((run) => !run.isActive)?.tldr).toBe("Feed description");
  });
  it("saves and stages without AI, extracts once without promoting the feed snippet to ready", async () => {
    await seed("one");
    await runBulkNewsAction(["one"], "save");
    await runBulkNewsAction(["one"], "stage_ide");
    expect(await prisma.ingestJob.count()).toBe(0);
    const feed = await queryNewsFeed({
      view: "staged",
      agentState: "unprocessed",
    });
    expect(feed.items).toHaveLength(1);
    expect(feed.counts.blocked).toBe(0);
    const item = {
      newsItemId: "one",
      expectedUpdatedAt: feed.items[0].updatedAt,
    };
    expect((await send({ action: "extract", item })).status).toBe(200);
    expect((await send({ action: "extract", item })).status).toBe(409);
    expect(await claimNextIngestJob(["process", "summarize"])).toBeNull();
    const job = await claimNextIngestJob(["extract"]);
    expect(job).toMatchObject({
      kind: "extract",
      skipHeavyMedia: true,
      forceDeep: false,
    });
    const extracted = await completeIngestJob(job!.jobId, {
      outcome: "extracted",
      extractionMethod: "article",
    });
    expect(extracted?.ingestStatus).toBe("partial");
    const saved = await send({
      action: "analyze",
      items: [{ ...item, expectedUpdatedAt: extracted?.updatedAt, ...summary }],
    });
    expect(saved.status).toBe(200);
    const after = await queryNewsFeed({
      view: "staged",
      agentState: "agent_processed",
    });
    expect(after.items[0]).toMatchObject({
      ingestStatus: "ready",
      isSaved: true,
      personalNote: "note",
      tldr: summary.tldr,
    });
  });
  it("recovers failures atomically, checks versions and retains analysis history", async () => {
    const a = await seed("a", "failed"),
      b = await seed("b", "ready");
    expect(
      (await queryNewsFeed({ view: "all", agentState: "failed" })).items.map(
        (i) => i.id
      )
    ).toEqual(["a"]);
    const payload = {
      action: "analyze",
      items: [
        { ...a, ...summary, replaceReady: false },
        { ...b, ...summary, replaceReady: false },
      ],
    };
    expect((await send(payload)).status).toBe(409);
    expect(await prisma.newsItemAnalysis.count()).toBe(0);
    payload.items[1].replaceReady = true;
    expect((await send(payload)).status).toBe(200);
    expect((await send(payload)).status).toBe(409);
    const row = await prisma.newsItem.findUniqueOrThrow({ where: { id: "a" } });
    expect(row.ingestStatus).toBe("ready");
    expect(
      (
        await send({
          action: "analyze",
          items: [
            {
              ...a,
              ...summary,
              expectedUpdatedAt: row.updatedAt.toISOString(),
              replaceReady: true,
            },
          ],
        })
      ).status
    ).toBe(200);
    expect(
      await prisma.newsItemAnalysis.count({ where: { newsItemId: "a" } })
    ).toBe(2);
    expect(
      await prisma.newsItemAnalysis.count({
        where: { newsItemId: "a", isActive: true },
      })
    ).toBe(1);
    expect(await prisma.ingestJob.count()).toBe(0);
  });
  it("releases pending cron processing from earlier deployments while leaving Share alone", async () => {
    await seed("old", "queued");
    await seed("share", "queued", "share");
    await prisma.ingestJob.createMany({
      data: [
        { newsItemId: "old", kind: "process" },
        { newsItemId: "share", kind: "process" },
      ],
    });
    await syncNewsSourcesCron({ onlyDue: true });
    const old = await prisma.newsItem.findUniqueOrThrow({
      where: { id: "old" },
      include: { jobs: true },
    });
    expect(old.ingestStatus).toBe("partial");
    expect(old.jobs[0].stage).toBe("superseded");
    expect(await claimNextIngestJob(["process"])).toMatchObject({
      newsItemId: "share",
    });
  });
  it("keeps explicit retry on cron extraction-only", async () => {
    await seed("retry");
    await reingestNewsItem("retry", true, {
      kind: "summarize",
      analysisPass: "vision",
    });
    expect(await claimNextIngestJob(["extract"])).toMatchObject({
      kind: "extract",
      skipHeavyMedia: true,
      forceDeep: false,
      analysisPass: "default",
    });
  });
});
