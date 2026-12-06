import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { previewFeedSource } from "@/lib/news/feed-discovery";
import { syncNewsSourcesCron } from "@/lib/news/rss-fetcher";
import { createNewsSource } from "@/lib/news/sources";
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

    // Complete discovery with 1 tombstoned video + 2 brand-new videos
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
            },
            {
              url: "https://www.tiktok.com/@ai_engineer/video/222",
              title: "Hybrid RAG Tips",
              description: "Short caption",
            },
            {
              url: "https://www.tiktok.com/@ai_engineer/photo/333",
              title: "Slide deck on MCP",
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
});
