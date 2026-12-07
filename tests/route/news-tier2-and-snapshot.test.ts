// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import dns from "node:dns";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { resolveAndValidateUrl, resolvePublicAddresses, UrlGuardError } from "@/lib/news/url-guard";
import { syncNewsSourcesCron } from "@/lib/news/rss-fetcher";
import { exportSourcesToOpml, parseOpmlFeeds } from "@/lib/news/opml";
import { getNewsRawText, isPrivateR2Configured, putNewsRawText } from "@/lib/r2-private";
import { POST as stagePost } from "@/app/api/news/jobs/[id]/stage/route";
import { POST as claimPost } from "@/app/api/news/jobs/claim/route";
import { POST as completePost } from "@/app/api/news/jobs/[id]/complete/route";
import { POST as resummarizePost } from "@/app/api/news/[id]/resummarize/route";
import { GET as opmlGet, POST as opmlPost } from "@/app/api/news/sources/opml/route";

const jsonRequest = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    ...(body !== undefined
      ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }
      : {}),
  });

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

async function cleanTables() {
  await prisma.newsSourceScan.deleteMany();
  await prisma.ingestJob.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
}

describe("Batch 4: RSS Tier 2, OPML, url-guard, stage & resummarize", () => {
  const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];

  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    vi.spyOn(dns.promises, "lookup").mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
    ] as never);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200 })));
    await cleanTables();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await cleanTables();
    await prisma.$disconnect();
  });

  it("url-guard allows public external domains when allowAnyPublicDomain=true while still blocking SSRF and unsafe ports", async () => {
    const allowed = await resolveAndValidateUrl("https://outside-blog.example.org/post-1", {
      allowAnyPublicDomain: true,
      lookupFn: publicLookup,
    });
    expect(allowed.domain).toBe("outside-blog.example.org");

    const addrs = await resolvePublicAddresses("outside-blog.example.org", publicLookup);
    expect(addrs).toEqual([{ address: "93.184.216.34", family: 4 }]);

    await expect(
      resolveAndValidateUrl("http://169.254.169.254/latest/meta-data", {
        allowAnyPublicDomain: true,
        lookupFn: publicLookup,
      })
    ).rejects.toThrow(UrlGuardError);

    await expect(
      resolveAndValidateUrl("https://outside-blog.example.org:22/ssh", {
        allowAnyPublicDomain: true,
        lookupFn: publicLookup,
      })
    ).rejects.toThrow(UrlGuardError);
  });

  it("syncNewsSourcesCron saves feedFallbackText, persists 301 feedUrl, allows up to 10 external links, and backs off on failures", async () => {
    const source = await prisma.newsSource.create({
      data: {
        name: "HN Aggregator",
        feedUrl: "https://old-agg.example.com/rss.xml",
        domain: "old-agg.example.com",
        enabled: true,
        allowExternalLinks: true,
      },
    });

    const baseMs = Date.now();
    const itemsXml = Array.from({ length: 12 }, (_, idx) => {
      const i = idx + 1;
      const pubDate = new Date(baseMs - i * 3_600_000).toUTCString();
      return `<item>
        <title>External Story ${i}</title>
        <link>https://external-${i}.example.net/article-${i}</link>
        <pubDate>${pubDate}</pubDate>
        <description><![CDATA[<p>Đây là nội dung tóm tắt dự phòng đủ dài để lưu vào feedFallbackText cho bài viết số ${i}.</p>]]></description>
      </item>`;
    }).join("\n");
    const rssBody = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Agg</title>${itemsXml}</channel></rss>`;

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://old-agg.example.com/rss.xml") {
        return new Response(null, {
          status: 301,
          headers: { Location: "https://new-agg.example.com/feed.xml" },
        });
      }
      if (url === "https://new-agg.example.com/feed.xml") {
        return new Response(rssBody, {
          status: 200,
          headers: { "Content-Type": "application/rss+xml", ETag: '"etag-1"' },
        });
      }
      return new Response(null, { status: 200 });
    });

    const summary = await syncNewsSourcesCron({
      lookupFn: publicLookup,
      fetchFn: fetchMock as unknown as typeof fetch,
      maxItemsPerSource: 20,
    });

    expect(summary.totalQueued).toBe(10);
    expect(summary.results[0].skippedReasons?.[0]?.code).toBe("EXTERNAL_LIMIT_REACHED");

    const updatedSource = await prisma.newsSource.findUnique({ where: { id: source.id } });
    expect(updatedSource?.feedUrl).toBe("https://new-agg.example.com/feed.xml");
    expect(updatedSource?.consecutiveFailures).toBe(0);
    expect(updatedSource?.nextFetchAt).toBeNull();

    const savedItems = await prisma.newsItem.findMany({ where: { sourceId: source.id } });
    expect(savedItems.length).toBe(10);
    expect(savedItems[0].feedFallbackText).toContain("feedFallbackText cho bài viết số");

    // Simulate repeated failures (>=2) -> exponential backoff & skipped on next due-only run unless force=true
    const failFetch = vi.fn(async () => new Response("Server error", { status: 502 }));
    await syncNewsSourcesCron({
      lookupFn: publicLookup,
      fetchFn: failFetch as unknown as typeof fetch,
      force: true,
    });
    const firstFail = await prisma.newsSource.findUnique({ where: { id: source.id } });
    expect(firstFail?.consecutiveFailures).toBe(1);
    expect(firstFail?.nextFetchAt).toBeNull();

    await syncNewsSourcesCron({
      lookupFn: publicLookup,
      fetchFn: failFetch as unknown as typeof fetch,
      force: true,
    });
    const failedSource = await prisma.newsSource.findUnique({ where: { id: source.id } });
    expect(failedSource?.consecutiveFailures).toBe(2);
    expect(failedSource?.nextFetchAt).not.toBeNull();

    const skippedSummary = await syncNewsSourcesCron({
      lookupFn: publicLookup,
      fetchFn: failFetch as unknown as typeof fetch,
      onlyDue: true,
    });
    expect(skippedSummary.sourcesProcessed).toBe(0);
  });

  it("handles OPML export/parse safely and GET/POST /api/news/sources/opml", async () => {
    const parsed = parseOpmlFeeds(`<?xml version="1.0" encoding="UTF-8"?>
      <opml version="2.0"><body>
        <outline text="Blog &amp; Tech" title="Blog &amp; Tech" xmlUrl="https://blog.example.org/rss.xml" />
      </body></opml>`);
    expect(parsed).toEqual([{ name: "Blog & Tech", feedUrl: "https://blog.example.org/rss.xml" }]);

    expect(() =>
      parseOpmlFeeds(`<!DOCTYPE opml [<!ENTITY xxe "bad">]><opml><body></body></opml>`)
    ).toThrow(/thực thể XML/i);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response('<?xml version="1.0"?><rss version="2.0"><channel><title>OPML Feed</title></channel></rss>', {
          status: 200,
          headers: { "Content-Type": "application/rss+xml" },
        })
      )
    );

    const importRes = await opmlPost(
      jsonRequest("http://localhost/api/news/sources/opml", "POST", {
        xml: '<opml version="2.0"><body><outline text="Test Feed" xmlUrl="https://opml-test.example.org/feed.xml" /></body></opml>',
      })
    );
    expect(importRes.status).toBe(200);
    expect(await importRes.json()).toEqual({
      total: 1,
      imported: 1,
      skipped: 0,
      errors: [],
    });

    const exportRes = await opmlGet(jsonRequest("http://localhost/api/news/sources/opml", "GET"));
    expect(exportRes.status).toBe(200);
    const exportedXml = await exportRes.text();
    expect(exportedXml).toContain("https://opml-test.example.org/feed.xml");
    const roundtrip = exportSourcesToOpml([
      {
        id: "1",
        name: 'AT&T "Tech"',
        feedUrl: "https://att.example.com/rss.xml",
        domain: "att.example.com",
        enabled: true,
        fetchIntervalDays: 1,
        fetchHour: 7,
        itemCount: 0,
        lastFetchedAt: null,
        lastError: null,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ]);
    expect(roundtrip).toContain("AT&amp;T &quot;Tech&quot;");

    const nestedOpml = `<?xml version="1.0" encoding="UTF-8"?>
      <opml version="2.0"><body>
        <outline text="Next.js">
          <outline text="Framework Updates" xmlUrl="https://fw-opml.example.org/atom.xml" />
        </outline>
      </body></opml>`;
    expect(parseOpmlFeeds(nestedOpml)).toEqual([
      {
        name: "Framework Updates",
        feedUrl: "https://fw-opml.example.org/atom.xml",
        folderName: "Next.js",
      },
    ]);

    await prisma.roadmap.upsert({
      where: { slug: "nextjs" },
      update: { title: "Next.js" },
      create: { slug: "nextjs", title: "Next.js", order: 1 },
    });
    const folderImportRes = await opmlPost(
      jsonRequest("http://localhost/api/news/sources/opml", "POST", { xml: nestedOpml })
    );
    expect(folderImportRes.status).toBe(200);
    const importedSource = await prisma.newsSource.findUnique({
      where: { feedUrl: "https://fw-opml.example.org/atom.xml" },
    });
    expect(importedSource?.defaultTopicSlug).toBe("nextjs");

    const groupedExportRes = await opmlGet(
      jsonRequest("http://localhost/api/news/sources/opml", "GET")
    );
    const groupedXml = await groupedExportRes.text();
    expect(groupedXml).toContain('<outline text="Next.js" title="Next.js">');
    const reparsed = parseOpmlFeeds(groupedXml);
    expect(
      reparsed.find((item) => item.feedUrl === "https://fw-opml.example.org/atom.xml")
    ).toMatchObject({
      name: "Framework Updates",
      folderName: "Next.js",
    });
  });

  it("handles private R2 no-op when unconfigured, job stage route, claim supportedKinds, and resummarize mode", async () => {
    expect(isPrivateR2Configured()).toBe(false);
    expect(await putNewsRawText("item-1", "Full raw article body")).toBeNull();
    expect(await getNewsRawText("news-raw/item-1.txt")).toBeNull();

    const item = await prisma.newsItem.create({
      data: {
        sourceUrl: "https://github.com/vercel/next.js",
        canonicalUrl: "https://github.com/vercel/next.js",
        domain: "github.com",
        platform: "article",
        origin: "manual",
        title: "Old Title",
        feedFallbackText: "Fallback raw text available for fast resummarize.",
        tags: "[]",
        ingestStatus: "ready",
        reviewStatus: "published",
      },
    });

    // Resummarize chooses mode="summarize" when feedFallbackText or extractedTextR2Key exists
    const resummarizeRes = await resummarizePost(
      jsonRequest(`http://localhost/api/news/${item.id}/resummarize`, "POST"),
      idContext(item.id)
    );
    expect(resummarizeRes.status).toBe(202);
    const resummarizeJson = await resummarizeRes.json();
    expect(resummarizeJson.mode).toBe("summarize");

    // Claim with only ["process"] skips summarize job
    const claimProcessOnly = await claimPost(
      jsonRequest("http://localhost/api/news/jobs/claim", "POST", { supportedKinds: ["process"] })
    );
    expect((await claimProcessOnly.json()).job).toBeNull();

    // Claim with ["process", "summarize"] claims it with feedFallbackText
    const claimBoth = await claimPost(
      jsonRequest("http://localhost/api/news/jobs/claim", "POST", {
        supportedKinds: ["process", "summarize"],
      })
    );
    const claimed = (await claimBoth.json()).job;
    expect(claimed.kind).toBe("summarize");
    expect(claimed.feedFallbackText).toBe("Fallback raw text available for fast resummarize.");

    // Stage endpoint updates running job stage
    const stageRes = await stagePost(
      jsonRequest(`http://localhost/api/news/jobs/${claimed.jobId}/stage`, "POST", {
        stage: "summarizing",
      }),
      idContext(claimed.jobId)
    );
    expect(stageRes.status).toBe(200);
    const jobRow = await prisma.ingestJob.findUnique({ where: { id: claimed.jobId } });
    expect(jobRow?.stage).toBe("summarizing");

    // Complete job cleanly even with rawText when private R2 is not configured
    const completeRes = await completePost(
      jsonRequest(`http://localhost/api/news/jobs/${claimed.jobId}/complete`, "POST", {
        outcome: "ready",
        extractionMethod: "article",
        rawText: "Updated snapshot text",
        summary: {
          title: "Next.js Snapshot Ready Title",
          tldr: "Tóm tắt đủ dài cho snapshot mode trong Batch 4.",
          takeaways: ["Takeaway một đủ năm chữ trở lên"],
          tags: ["nextjs"],
          language: "vi",
        },
      }),
      idContext(claimed.jobId)
    );
    expect(completeRes.status).toBe(200);
  });
});
