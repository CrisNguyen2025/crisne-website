import "../setup/isolated-test-db";
import { afterAll, afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { POST } from "@/app/api/news/lifecycle/route";
import { POST as ask } from "@/app/api/news/[id]/ask-abot/route";
import { queryNewsFeed, runBulkNewsAction, updateNewsItem } from "@/lib/news/queries";
import { purgeExpiredDismissedNewsItems } from "@/lib/news/purge";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/write-access", () => ({ requireWriteAccess: auth }));
const day = 86400000;
function req(body: unknown) {
  return new NextRequest("http://localhost/api/news/lifecycle", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
async function run(input: unknown) {
  const response = await POST(req(input));
  expect(response.status).toBe(200);
  return response.json();
}
function seed(id: string) {
  const url = "https://example.com/" + id;
  return prisma.newsItem.create({
    data: {
      id,
      sourceUrl: url,
      canonicalUrl: url,
      domain: "example.com",
      origin: "cron",
      title: "Title " + id,
      ingestStatus: "ready",
      platform: "article",
      personalNote: "private",
      sourceId: "feed",
    },
  });
}
function get(id: string) {
  return prisma.newsItem.findUniqueOrThrow({ where: { id } });
}

describe("News lifecycle", () => {
  beforeEach(async () => {
    auth.mockResolvedValue(null);
    await prisma.newsItem.deleteMany();
    await prisma.newsDecision.deleteMany();
    await prisma.newsSource.deleteMany();
    await prisma.newsSource.create({
      data: { id: "feed", name: "News", feedUrl: "https://example.com/rss", domain: "example.com" },
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("requires Owner and explicit confirmation before deletion", async () => {
    auth.mockResolvedValueOnce(NextResponse.json({}, { status: 401 }));
    expect((await POST(req({ action: "insights" }))).status).toBe(401);
    expect((await POST(req({ action: "delete", targets: [{ id: "a" }] }))).status).toBe(400);
  });

  it("restores original archive dates, pin and reminder once, without resetting dismiss on retry", async () => {
    await seed("a");
    await updateNewsItem("a", { isArchived: true, compactSummary: "brief" });
    await run({ action: "pin", id: "a", pinned: true });
    await run({ action: "remind", id: "a", days: 7 });
    const original = await get("a");
    const undoIds: string[] = [];
    await runBulkNewsAction(["a"], "dismiss", { undoIds });
    const first = await get("a");
    expect(first.pinned).toBe(false);
    expect(first.remindAt).toBeNull();
    await runBulkNewsAction(["a"], "dismiss");
    expect((await get("a")).dismissedAt).toEqual(first.dismissedAt);
    await run({ action: "undo", ids: undoIds });
    expect(await get("a")).toMatchObject({
      archivedAt: original.archivedAt,
      remindAt: original.remindAt,
      pinned: true,
      compactSummary: "brief",
    });
    expect((await POST(req({ action: "undo", ids: undoIds }))).status).toBe(409);
    const pinned = await queryNewsFeed({ view: "savedArchived", shelf: "pinned" });
    expect(pinned.items.map((i) => i.id)).toEqual(["a"]);
    expect((await queryNewsFeed({ view: "savedArchived", shelf: "due" })).items).toHaveLength(0);
  });

  it("rejects stale undo and extension and skips changed rows in a delete preview", async () => {
    await seed("a");
    await seed("b");
    const undoIds: string[] = [];
    await runBulkNewsAction(["a", "b"], "dismiss", { undoIds });
    const { targets } = await run({ action: "preview", filter: "q=title" });
    expect(targets).toHaveLength(2);
    const extend = { action: "extend", ids: ["a"], versions: { a: 1 } };
    await run(extend);
    expect((await POST(req(extend))).status).toBe(409);
    expect((await POST(req({ action: "undo", ids: undoIds }))).status).toBe(409);
    expect((await run({ action: "delete", targets, confirmDelete: true })).affectedCount).toBe(1);
    expect((await get("a")).reviewStatus).toBe("dismissed");
  });

  it("keeps the extended deadline, expires exactly at cutoff and keeps source totals through purge", async () => {
    await seed("a");
    await runBulkNewsAction(["a"], "dismiss");
    await run({ action: "reason", id: "a", reason: "known" });
    const original = await get("a");
    await run({ action: "extend", ids: ["a"], versions: { a: 1 } });
    const deadline = original.dismissedAt!.getTime() + 28 * day;
    expect((await purgeExpiredDismissedNewsItems(new Date(deadline - 1))).purgedCount).toBe(0);
    expect((await purgeExpiredDismissedNewsItems(new Date(deadline))).purgedCount).toBe(1);
    const result = await run({ action: "insights" });
    expect(result.sources[0]).toMatchObject({ total: 1, dismissed: 1, reasons: { known: 1 } });
    await purgeExpiredDismissedNewsItems(new Date(deadline + 3 * day));
    expect((await run({ action: "insights" })).sources[0].total).toBe(0);
  });

  it("restores to each destination and requires a choice for existing Publication", async () => {
    await seed("a");
    await prisma.publication.create({ data: { newsItemId: "a", token: crypto.randomUUID() } });
    await runBulkNewsAction(["a"], "dismiss");
    const move = { action: "move", ids: ["a"], destination: "archive" };
    expect((await POST(req(move))).status).toBe(409);
    await run({ ...move, publication: "revoke" });
    expect(await prisma.publication.count({ where: { newsItemId: "a" } })).toBe(0);
    expect((await get("a")).archivedAt).toBeTruthy();
    await run({ ...move, destination: "saved" });
    expect(await get("a")).toMatchObject({ isSaved: true, archivedAt: null, purgeAfter: null });
    await runBulkNewsAction(["a"], "dismiss");
    await run({ ...move, destination: "inbox" });
    expect(await get("a")).toMatchObject({
      isSaved: false,
      archivedAt: null,
      dismissedAt: null,
      reviewStatus: "published",
    });
    expect((await run({ action: "insights" })).sources[0].total).toBe(0);
  });

  it("handles source pause, frequency, block and unblock independently", async () => {
    await seed("a");
    await runBulkNewsAction(["a"], "dismiss");
    await run({ action: "block", id: "a", blocked: true });
    await run({ action: "source", id: "feed", change: "pause" });
    await run({ action: "source", id: "feed", change: "weekly" });
    const stats = await run({ action: "insights" });
    expect(stats.blocked).toContain("https://example.com/a");
    expect(stats.sources[0].interval).toBe(7);
    expect(stats.sources[0].pausedUntil).toBeTruthy();
    await run({ action: "unblock", url: "https://example.com/a" });
    await run({ action: "source", id: "feed", change: "resume" });
    expect((await run({ action: "insights" })).sources[0].pausedUntil).toBeNull();
  });

  it("rechecks selected Cbot sources each turn and omits personal notes", async () => {
    vi.stubEnv("RAG_SERVICE_URL", "http://localhost");
    vi.stubEnv("RAG_INTERNAL_KEY", crypto.randomUUID());
    const upstream = vi
      .fn<(url: string, options: RequestInit) => Promise<Response>>()
      .mockResolvedValue(Response.json({ answer: "[1]" }));
    vi.stubGlobal("fetch", upstream);
    await seed("a");
    await seed("b");
    await run({ action: "move", ids: ["a", "b"], destination: "archive" });
    const query = () =>
      ask(req({ archiveIds: ["b", "a"], question: "So sánh hai nguồn" }), {
        params: Promise.resolve({ id: "b" }),
      });
    expect((await query()).status).toBe(200);
    const body = String(upstream.mock.calls[0][1].body);
    expect(body).not.toContain("private");
    expect(body).toContain("[1] Title b");
    await runBulkNewsAction(["a"], "dismiss");
    expect((await query()).status).toBe(409);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("previews all matching pages and never sweeps newly arrived items", async () => {
    const timestamp = new Date();
    await prisma.newsItem.createMany({
      data: Array.from({ length: 51 }, (_, index) => ({
        title: "Lost " + index,
        domain: "example.com",
        sourceUrl: "source-" + index,
        canonicalUrl: "unique-" + index,
        origin: "manual",
        platform: "article",
        reviewStatus: "dismissed",
        dismissedAt: timestamp,
      })),
    });
    const { targets } = await run({ action: "preview", filter: "q=lost&limit=10" });
    expect(targets).toHaveLength(51);
    await seed("late");
    await runBulkNewsAction(["late"], "dismiss");
    const remove = (batch: unknown[]) =>
      run({ action: "delete", targets: batch, confirmDelete: true });
    expect((await remove(targets.slice(0, 50))).affectedCount).toBe(50);
    expect((await remove(targets.slice(50))).affectedCount).toBe(1);
    expect((await get("late")).reviewStatus).toBe("dismissed");
  });

  it("drains 501 expired rows across two scheduled runs, preserving non-expired rows", async () => {
    const now = new Date();
    const deadline = new Date(now.getTime() + 2 * day);
    await prisma.newsItem.createMany({
      data: Array.from({ length: 502 }, (_, index) => ({
        title: "Expired " + index,
        domain: "example.com",
        sourceUrl: "src-" + index,
        canonicalUrl: "url-" + index,
        origin: "cron",
        platform: "article",
        reviewStatus: "dismissed",
        dismissedAt: new Date(now.getTime() - 14 * day),
        purgeAfter: index === 501 ? deadline : now,
      })),
    });
    expect((await purgeExpiredDismissedNewsItems(now)).purgedCount).toBe(500);
    expect((await purgeExpiredDismissedNewsItems(now)).purgedCount).toBe(1);
    const result = await queryNewsFeed({ view: "dismissed", shelf: "expiring" });
    expect(result.items.map((it) => it.title)).toEqual(["Expired 501"]);
  });

  it("only suggests changing frequency from 20 decisions and an 80% dismiss rate", async () => {
    const decisions = Array.from({ length: 20 }, (_, index) => ({
      itemId: "stat-" + index,
      sourceId: "feed",
      dismissed: index < 16,
      decidedAt: new Date(),
    }));
    const suggestion = async () =>
      (await run({ action: "insights" })).sources[0].suggestLowerFrequency;
    await prisma.newsDecision.createMany({ data: decisions.slice(0, 19) });
    expect(await suggestion()).toBe(false);
    await prisma.newsDecision.create({ data: decisions[19] });
    expect(await suggestion()).toBe(true);
    await prisma.newsDecision.update({ where: { itemId: "stat-0" }, data: { dismissed: false } });
    expect(await suggestion()).toBe(false);
  });
});
