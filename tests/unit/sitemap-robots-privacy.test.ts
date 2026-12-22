import { beforeEach, describe, expect, it, vi } from "vitest";

const r2Mocks = vi.hoisted(() => ({
  deleteNewsPrivateSnapshots: vi.fn().mockResolvedValue(2),
}));

const prismaMocks = vi.hoisted(() => ({
  newsItem: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  newsUndo: { deleteMany: vi.fn() },
  newsDecision: { deleteMany: vi.fn() },
  newsDismissedTombstone: {
    deleteMany: vi.fn(),
    createMany: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/r2-private", () => r2Mocks);
vi.mock("@/lib/prisma", () => ({ prisma: prismaMocks }));

import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { purgeExpiredDismissedNewsItems } from "@/lib/news/purge";

describe("Owner-only sitemap/robots & R2 private snapshot purge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMocks.$transaction.mockImplementation(
      async (cb: (tx: typeof prismaMocks) => Promise<unknown>) => cb(prismaMocks),
    );
  });

  it("exposes zero private Topic or Lesson URLs in /sitemap.xml (ADR-0022)", () => {
    expect(sitemap()).toEqual([]);
  });

  it("disallows crawlers everywhere except Publication links in /robots.txt", () => {
    const cfg = robots();
    expect(cfg.rules).toEqual([{ userAgent: "*", allow: "/p/", disallow: "/" }]);
    expect(cfg.sitemap).toBeUndefined();
  });

  it("deletes R2 private snapshots only for purged NewsItems without KnowledgeProvenance", async () => {
    prismaMocks.newsItem.findMany.mockResolvedValue([
      {
        id: "news-orphan",
        _count: { provenances: 0 },
        canonicalUrl: "https://a.test/1",
        sourceId: "src-1",
        origin: "cron",
      },
      {
        id: "news-cited",
        _count: { provenances: 1 },
        canonicalUrl: "https://a.test/2",
        sourceId: null,
        origin: "manual",
      },
    ]);
    prismaMocks.newsItem.deleteMany.mockResolvedValue({ count: 2 });

    const res = await purgeExpiredDismissedNewsItems(new Date("2026-12-06T00:00:00Z"));

    expect(res).toEqual({ purgedCount: 2, tombstoneCount: 1 });
    expect(r2Mocks.deleteNewsPrivateSnapshots).toHaveBeenCalledTimes(1);
    expect(r2Mocks.deleteNewsPrivateSnapshots).toHaveBeenCalledWith(["news-orphan"]);
  });
});
