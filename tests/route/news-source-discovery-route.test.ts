import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { previewFeedSource } from "@/lib/news/feed-discovery";
import { syncNewsSourcesCron } from "@/lib/news/rss-fetcher";
import { createNewsSource, updateNewsSource } from "@/lib/news/sources";
import { resolveAndValidateUrl } from "@/lib/news/url-guard";
import { POST as claimItemJobPost } from "@/app/api/news/jobs/claim/route";
import { POST as claimDiscoveryPost } from "@/app/api/news/sources/jobs/claim/route";
import { POST as completeDiscoveryPost } from "@/app/api/news/sources/jobs/[id]/complete/route";

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });
const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];

async function cleanTables() {
  await prisma.sourceDiscoveryJob.deleteMany();
  await prisma.newsSourceScan.deleteMany();
  await prisma.newsItemAnalysis.deleteMany();
  await prisma.ingestJob.deleteMany();
  await prisma.newsDismissedTombstone.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
}

describe("Facebook URL guard + Phase 2 TikTok @creator SourceDiscoveryJob queue", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await cleanTables();
  });

  afterAll(async () => {
    await cleanTables();
    await prisma.$disconnect();
  });

  it("whitelists Facebook, resolves /share/* redirects, strips tracking params, and preserves v/story_fbid/id", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/share/v/abc123")) {
        return new Response(null, {
          status: 302,
          headers: {
            location:
              "https://m.facebook.com/watch/?v=99887766&mibextid=WC7FNe&__cft__[0]=AZX&fbclid=IwAR1",
          },
        });
      }
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;

    const resolvedShare = await resolveAndValidateUrl(
      "https://www.facebook.com/share/v/abc123/",
      { lookupFn: publicLookup, fetchFn: mockFetch }
    );
    expect(resolvedShare.platform).toBe("facebook");
    expect(resolvedShare.domain).toBe("facebook.com");
    expect(resolvedShare.canonicalUrl).toBe("https://facebook.com/watch?v=99887766");

    const resolvedPermalink = await resolveAndValidateUrl(
      "https://web.facebook.com/permalink.php?story_fbid=pfbid0123&id=100099&rdid=xyz&__tn__=-R",
      { lookupFn: publicLookup, resolveRedirects: false }
    );
    expect(resolvedPermalink.platform).toBe("facebook");
    expect(resolvedPermalink.canonicalUrl).toBe(
      "https://facebook.com/permalink.php?id=100099&story_fbid=pfbid0123"
    );
  });

  it("detects TikTok @creator source, queues SourceDiscoveryJob on cron, deduplicates, and claims videos in Default light mode", async () => {
    writeAccess.requireWriteAccess.mockResolvedValueOnce(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );
    const deniedClaim = await claimDiscoveryPost(
      new NextRequest("http://localhost/api/news/sources/jobs/claim", { method: "POST" })
    );
    expect(deniedClaim.status).toBe(401);

    const preview = await previewFeedSource("https://www.tiktok.com/@ai_engineer?is_from_webapp=1", {
      lookupFn: publicLookup,
    });
    expect(preview.sourceType).toBe("tiktok_profile");
    expect(preview.format).toBe("tiktok_profile");
    expect(preview.resolvedFeedUrl).toBe("https://www.tiktok.com/@ai_engineer");

    const source = await createNewsSource(
      {
        name: "AI Engineer TikTok",
        feedUrl: preview.resolvedFeedUrl,
        enabled: true,
        maxItemsPerScan: 3,
      },
      { lookupFn: publicLookup }
    );
    expect(source.sourceType).toBe("tiktok_profile");
    expect(source.maxItemsPerScan).toBe(3);

    // Pre-create a dismissed tombstone for one old video so discovery must skip it
    await prisma.newsDismissedTombstone.create({
      data: {
        canonicalUrl: "https://tiktok.com/@ai_engineer/video/111",
        sourceId: source.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    // Trigger scan for this TikTok source -> creates a pending SourceDiscoveryJob
    await syncNewsSourcesCron({ sourceId: source.id, lookupFn: publicLookup });

    const claimRes = await claimDiscoveryPost(
      new NextRequest("http://localhost/api/news/sources/jobs/claim", { method: "POST" })
    );
    expect(claimRes.status).toBe(200);
    const claimed = (await claimRes.json()).job;
    expect(claimed.sourceId).toBe(source.id);
    expect(claimed.maxItems).toBe(3);
    expect(claimed.targetUrl).toBe("https://www.tiktok.com/@ai_engineer");

    // Complete discovery with 1 tombstoned video + 2 brand-new videos published after crawlSince
    const afterSaveIso = new Date(Date.now() + 60_000).toISOString();
    const completeRes = await completeDiscoveryPost(
      new NextRequest(`http://localhost/api/news/sources/jobs/${claimed.jobId}/complete`, {
        method: "POST",
        body: JSON.stringify({
          outcome: "ready",
          attempt: claimed.attempts,
          items: [
            {
              url: "https://www.tiktok.com/@ai_engineer/video/111",
              title: "Old dismissed clip",
              publishedAt: afterSaveIso,
            },
            {
              url: "https://www.tiktok.com/@ai_engineer/video/222",
              title: "Hybrid RAG Tips",
              description: "Short caption",
              publishedAt: afterSaveIso,
            },
            {
              url: "https://www.tiktok.com/@ai_engineer/photo/333",
              title: "Slide deck on MCP",
              publishedAt: afterSaveIso,
            },
          ],
        }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(claimed.jobId)
    );
    expect(completeRes.status).toBe(200);
    const completedSummary = (await completeRes.json()).result;
    expect(completedSummary.queued).toBe(2);
    expect(completedSummary.duplicates).toBe(1);

    // Claim the resulting IngestJob -> verify it runs in Default light mode (skipHeavyMedia = true!)
    const itemClaimRes = await claimItemJobPost(
      new NextRequest("http://localhost/api/news/jobs/claim", {
        method: "POST",
        body: JSON.stringify({ supportedKinds: ["process", "summarize"] }),
        headers: { "Content-Type": "application/json" },
      })
    );
    const itemJob = (await itemClaimRes.json()).job;
    expect(itemJob.origin).toBe("cron");
    expect(itemJob.analysisPass).toBe("default");
    expect(itemJob.skipHeavyMedia).toBe(true);
  });

  it("filters pinned/old and undated TikTok videos by crawlSince, decodes Snowflake fallback, and disables skipHeavyMedia when autoDeepSummarize is enabled", async () => {
    const source = await createNewsSource(
      {
        name: "TikTok @trihuynh.dev2026",
        feedUrl: "https://www.tiktok.com/@trihuynh.dev2026",
        sourceType: "tiktok_profile",
        enabled: true,
        maxItemsPerScan: 2,
        autoDeepSummarize: true,
        crawlSince: "2026-12-10T00:00:00Z",
      },
      { lookupFn: publicLookup }
    );
    expect(source.autoDeepSummarize).toBe(true);
    expect(source.lazySummarize).toBe(false);
    expect(source.crawlSince).toBe("2026-12-10T00:00:00.000Z");

    await syncNewsSourcesCron({ sourceId: source.id, lookupFn: publicLookup });
    const claimRes = await claimDiscoveryPost(
      new NextRequest("http://localhost/api/news/sources/jobs/claim", { method: "POST" })
    );
    const claimed = (await claimRes.json()).job;
    expect(claimed).not.toBeNull();

    const completeRes = await completeDiscoveryPost(
      new NextRequest(`http://localhost/api/news/sources/jobs/${claimed.jobId}/complete`, {
        method: "POST",
        body: JSON.stringify({
          outcome: "ready",
          attempt: claimed.attempts,
          items: [
            {
              // Pinned old video
              url: "https://www.tiktok.com/@trihuynh.dev2026/video/7700000000000000001",
              title: "Pinned intro",
              publishedAt: "2026-11-01T10:00:00Z",
            },
            {
              // Undated short fake id -> fail-closed skipped
              url: "https://www.tiktok.com/@trihuynh.dev2026/video/999",
              title: "Undated unknown clip",
            },
            {
              // Old Snowflake ID only (2026-12-07T16:50:50Z) -> skipped
              url: "https://www.tiktok.com/@trihuynh.dev2026/video/7716605608882965781",
              title: "Old A2A clip",
            },
            {
              // New Snowflake ID only (2026-12-12T16:47:53Z) -> kept & backfilled
              url: "https://www.tiktok.com/@trihuynh.dev2026/video/7718460272641379604",
              title: "Cloudflare Git in TS",
            },
            {
              // New explicit publishedAt -> kept
              url: "https://www.tiktok.com/@trihuynh.dev2026/video/7718321356990942482",
              title: "Claude Code tests",
              publishedAt: "2026-12-12T07:49:06Z",
            },
            {
              // 3rd new item -> dropped by maxItems=2
              url: "https://www.tiktok.com/@trihuynh.dev2026/video/7717705760200789269",
              title: "Uber software factory",
              publishedAt: "2026-12-10T16:00:06Z",
            },
          ],
        }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(claimed.jobId)
    );
    expect(completeRes.status).toBe(200);
    const summary = (await completeRes.json()).result;
    expect(summary.queued).toBe(2);
    expect(summary.skippedStale).toBe(3);
    expect(summary.skippedOverCap).toBe(1);

    const storedItems = await prisma.newsItem.findMany({ orderBy: { publishedAt: "desc" } });
    expect(storedItems.map((i) => i.title)).toEqual(["Cloudflare Git in TS", "Claude Code tests"]);
    expect(storedItems[0].publishedAt?.toISOString()).toBe("2026-12-12T16:47:53.000Z");

    // Claim the resulting IngestJob -> skipHeavyMedia is false while forceDeep stays false (caption-first!)
    const itemClaimRes = await claimItemJobPost(
      new NextRequest("http://localhost/api/news/jobs/claim", {
        method: "POST",
        body: JSON.stringify({ supportedKinds: ["process", "summarize"] }),
        headers: { "Content-Type": "application/json" },
      })
    );
    const itemJob = (await itemClaimRes.json()).job;
    expect(itemJob.origin).toBe("cron");
    expect(itemJob.forceDeep).toBe(false);
    expect(itemJob.skipHeavyMedia).toBe(false);

    // Toggling lazySummarize ON clears autoDeepSummarize and vice versa
    const toggledLazy = await updateNewsSource(source.id, { lazySummarize: true }, { lookupFn: publicLookup });
    expect(toggledLazy?.lazySummarize).toBe(true);
    expect(toggledLazy?.autoDeepSummarize).toBe(false);

    const toggledAuto = await updateNewsSource(source.id, { autoDeepSummarize: true }, { lookupFn: publicLookup });
    expect(toggledAuto?.autoDeepSummarize).toBe(true);
    expect(toggledAuto?.lazySummarize).toBe(false);
  });
});
