import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { enqueueNewsUrl } from "@/lib/news/ingest";
import {
  DISCOVERY_SOURCE_TYPES,
  isDiscoverySourceType,
  parseNewsSourceLazySummarize,
} from "@/lib/news/schemas";

const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];

async function cleanDb() {
  await prisma.ingestJob.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
}

describe("Phase 4 multi-source discovery schemas & lazySummarize cron ingest", () => {
  beforeEach(async () => {
    await cleanDb();
  });

  afterAll(async () => {
    await cleanDb();
    await prisma.$disconnect();
  });

  it("recognizes all 4 non-RSS discovery source types and parses lazySummarize from configJson", () => {
    expect(Array.from(DISCOVERY_SOURCE_TYPES)).toEqual([
      "tiktok_profile",
      "github_release",
      "youtube_channel",
      "web_changelog",
    ]);
    expect(isDiscoverySourceType("github_release")).toBe(true);
    expect(isDiscoverySourceType("youtube_channel")).toBe(true);
    expect(isDiscoverySourceType("web_changelog")).toBe(true);
    expect(isDiscoverySourceType("rss")).toBe(false);

    expect(parseNewsSourceLazySummarize('{"lazySummarize":true}')).toBe(true);
    expect(parseNewsSourceLazySummarize('{"lazySummarize":false}')).toBe(false);
    expect(parseNewsSourceLazySummarize("{}")).toBe(false);
  });

  it("stores cron item as metadata_only partial without creating an IngestJob when lazySummarize is enabled", async () => {
    const res = await enqueueNewsUrl(
      {
        url: "https://nextjs.org/blog/next-16-lazy-test",
        origin: "cron",
        title: "Next.js 16 Lazy Item",
        feedFallbackText: "Release summary from RSS description without calling LLM.",
      },
      {
        lookupFn: publicLookup,
        preloadedSourceDomains: ["nextjs.org"],
        skipWake: true,
        lazySummarize: true,
      }
    );

    expect(res.status).toBe("queued");
    if (res.status !== "queued") {
      throw new Error(`Expected queued result, received ${res.status}`);
    }
    expect(res.jobId).toBeUndefined();
    expect(res.item.ingestStatus).toBe("partial");
    expect(res.item.extractionMethod).toBe("metadata_only");
    expect(res.item.tldr).toContain("Release summary from RSS description");
    expect(await prisma.ingestJob.count()).toBe(0);
  });
});
