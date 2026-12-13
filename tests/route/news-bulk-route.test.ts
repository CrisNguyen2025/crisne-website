// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { POST as bulkPost } from "@/app/api/news/bulk/route";

const makeRequest = (body: unknown) =>
  new NextRequest("http://localhost/api/news/bulk", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });

async function cleanNewsTables() {
  await prisma.ingestJob.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
}

async function seedNewsItem(suffix: string, overrides: Partial<{ isSaved: boolean; readState: string; reviewStatus: string }> = {}) {
  return prisma.newsItem.create({
    data: {
      sourceUrl: `https://example.com/${suffix}`,
      canonicalUrl: `https://example.com/${suffix}`,
      domain: "example.com",
      platform: "article",
      origin: "manual",
      title: `Bài viết ${suffix}`,
      tags: JSON.stringify([]),
      ingestStatus: "ready",
      reviewStatus: overrides.reviewStatus ?? "published",
      readState: overrides.readState ?? "unread",
      isSaved: overrides.isSaved ?? false,
    },
  });
}

describe("POST /api/news/bulk route", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200 })));
    await cleanNewsTables();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await cleanNewsTables();
    await prisma.$disconnect();
  });

  it("rejects unauthorized requests with 401", async () => {
    writeAccess.requireWriteAccess.mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const res = await bulkPost(makeRequest({ ids: ["id-1"], action: "save" }));
    expect(res.status).toBe(401);
  });

  it("validates empty ids, >50 ids, and invalid action", async () => {
    const emptyRes = await bulkPost(makeRequest({ ids: [], action: "save" }));
    expect(emptyRes.status).toBe(400);

    const tooManyIds = Array.from({ length: 51 }, (_, idx) => `id-${idx}`);
    const maxRes = await bulkPost(makeRequest({ ids: tooManyIds, action: "save" }));
    expect(maxRes.status).toBe(400);

    const badActionRes = await bulkPost(makeRequest({ ids: ["id-1"], action: "archive_all" }));
    expect(badActionRes.status).toBe(400);
  });

  it("executes save, mark_read, dismiss, reingest, and delete actions", async () => {
    const a = await seedNewsItem("a");
    const b = await seedNewsItem("b");
    const c = await seedNewsItem("c");

    const saveRes = await bulkPost(makeRequest({ ids: [a.id, b.id], action: "save" }));
    expect(saveRes.status).toBe(200);
    expect(await saveRes.json()).toEqual({ affectedCount: 2 });

    const savedRows = await prisma.newsItem.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(savedRows.every((r) => r.isSaved && r.reviewStatus === "published")).toBe(true);

    const readRes = await bulkPost(makeRequest({ ids: [a.id, c.id], action: "mark_read" }));
    expect(readRes.status).toBe(200);
    expect(await readRes.json()).toEqual({ affectedCount: 2 });

    const readRows = await prisma.newsItem.findMany({ where: { id: { in: [a.id, c.id] } } });
    expect(readRows.every((r) => r.readState === "read")).toBe(true);

    const dismissRes = await bulkPost(makeRequest({ ids: [b.id], action: "dismiss" }));
    expect(dismissRes.status).toBe(200);
    expect(await dismissRes.json()).toEqual({ affectedCount: 1 });
    const bRow = await prisma.newsItem.findUnique({ where: { id: b.id } });
    expect(bRow?.reviewStatus).toBe("dismissed");
    expect(bRow?.isSaved).toBe(false);

    const reingestRes = await bulkPost(makeRequest({ ids: [a.id, c.id], action: "reingest" }));
    expect(reingestRes.status).toBe(200);
    expect(await reingestRes.json()).toEqual({ affectedCount: 2 });
    const jobs = await prisma.ingestJob.findMany({ where: { newsItemId: { in: [a.id, c.id] } } });
    expect(jobs.length).toBe(2);

    const deleteRes = await bulkPost(makeRequest({ ids: [a.id, b.id], action: "delete" }));
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ affectedCount: 2 });
    const remaining = await prisma.newsItem.findMany();
    expect(remaining.map((r) => r.id)).toEqual([c.id]);
  });

  it("stages and unstages items for IDE queue via bulk stage_ide / unstage_ide", async () => {
    const a = await seedNewsItem("stage-a");
    const dismissed = await seedNewsItem("stage-dismissed", { reviewStatus: "dismissed" });

    const stageRes = await bulkPost(
      makeRequest({ ids: [a.id, dismissed.id], action: "stage_ide" })
    );
    expect(stageRes.status).toBe(200);
    expect(await stageRes.json()).toEqual({ affectedCount: 1 });

    const stagedRow = await prisma.newsItem.findUniqueOrThrow({ where: { id: a.id } });
    expect(stagedRow.isSaved).toBe(true);
    expect(stagedRow.summaryMeta).toContain('"ideStage"');

    const unstageRes = await bulkPost(makeRequest({ ids: [a.id], action: "unstage_ide" }));
    expect(unstageRes.status).toBe(200);
    expect(await unstageRes.json()).toEqual({ affectedCount: 1 });

    const unstagedRow = await prisma.newsItem.findUniqueOrThrow({ where: { id: a.id } });
    expect(unstagedRow.summaryMeta).toBeNull();
  });
});
