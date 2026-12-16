// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import dns from "node:dns";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import {
  NEWS_INITIAL_SYNC_MAX_ITEMS,
  scheduleInitialNewsSourceSync,
  syncNewsSourcesCron,
} from "@/lib/news/rss-fetcher";
import { listNewsSources } from "@/lib/news/sources";
import {
  NEWS_SOURCE_SCAN_HISTORY_LIMIT,
  recordNewsSourceScans,
} from "@/lib/news/source-scans";
import { GET as sourceScansGet } from "@/app/api/news/sources/[id]/scans/route";
import { PATCH as newsItemPatch } from "@/app/api/news/[id]/route";
import { GET as cronGet, POST as cronPost } from "@/app/api/news/cron/route";
import {
  GET as sourcesGet,
  POST as sourcesPost,
} from "@/app/api/news/sources/route";
import {
  DELETE as sourceDelete,
  PATCH as sourcePatch,
} from "@/app/api/news/sources/[id]/route";

const jsonRequest = (
  url: string,
  method: string,
  body?: unknown,
  headers?: Record<string, string>
) =>
  new NextRequest(url, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(headers ?? {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

// Feed dates stay inside the freshness window (new sources pull the last 7 days) whatever day the suite runs
// Whole seconds: RFC 822 pubDate has no milliseconds
const POST_1_PUBLISHED_AT = new Date(Math.floor((Date.now() - 86_400_000) / 1000) * 1000);
const POST_2_PUBLISHED_AT = new Date(POST_1_PUBLISHED_AT.getTime() + 3_600_000);

const SAMPLE_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Custom Eng Blog</title>
    <item>
      <title>Bài số 1 từ RSS</title>
      <link>https://custom-eng.blog/posts/post-1?utm_source=rss</link>
      <pubDate>${POST_1_PUBLISHED_AT.toUTCString()}</pubDate>
    </item>
    <item>
      <title>Bài số 2 từ RSS</title>
      <link>https://custom-eng.blog/posts/post-2</link>
      <pubDate>${POST_2_PUBLISHED_AT.toUTCString()}</pubDate>
    </item>
  </channel>
</rss>`;

async function cleanNewsTables() {
  await prisma.knowledgeProvenance.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
  await prisma.newsDismissedTombstone.deleteMany();
  await prisma.newsSourceScan.deleteMany();
  await prisma.ingestJob.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
}

describe("news sources CRUD & cron RSS sync routes", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    vi.spyOn(dns.promises, "lookup").mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
    ] as never);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        if (url === "https://custom-eng.blog/feed.xml") {
          if (headers.get("if-none-match") === '"etag-v1"') {
            return new Response(null, {
              status: 304,
              headers: { etag: '"etag-v1"' },
            });
          }
          return new Response(SAMPLE_RSS_XML, {
            status: 200,
            headers: {
              "Content-Type": "application/rss+xml",
              etag: '"etag-v1"',
              "last-modified": "Sun, 22 Nov 2026 07:05:00 GMT",
            },
          });
        }
        if (url === "https://broken-feed.blog/rss.xml") {
          return new Response("Server Error", { status: 500 });
        }
        return new Response(null, { status: 200 });
      })
    );
    await cleanNewsTables();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await cleanNewsTables();
    await prisma.$disconnect();
  });

  it("rejects unauthorized callers on sources CRUD and cron endpoints", async () => {
    writeAccess.requireWriteAccess.mockResolvedValue(
      new Response("Unauthorized", { status: 401 })
    );

    const responses = await Promise.all([
      sourcesGet(jsonRequest("http://localhost/api/news/sources", "GET")),
      sourcesPost(
        jsonRequest("http://localhost/api/news/sources", "POST", {
          name: "X",
          feedUrl: "https://vercel.com/atom",
        })
      ),
      sourcePatch(
        jsonRequest("http://localhost/api/news/sources/s1", "PATCH", { enabled: false }),
        idContext("s1")
      ),
      sourceDelete(
        jsonRequest("http://localhost/api/news/sources/s1", "DELETE"),
        idContext("s1")
      ),
      cronPost(jsonRequest("http://localhost/api/news/cron", "POST")),
    ]);

    expect(responses.map((r) => r.status)).toEqual([401, 401, 401, 401, 401]);
  });

  it("creates, lists, updates, and deletes NewsSource with duplicate and SSRF protection", async () => {
    const createRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Custom Eng Blog",
        feedUrl: "https://www.custom-eng.blog/feed.xml",
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).source;
    expect(created.domain).toBe("custom-eng.blog");
    expect(created).not.toHaveProperty("defaultTags");
    // No schedule given: every day at the default 07:00 (Vietnam time)
    expect(created).toMatchObject({ fetchIntervalDays: 1, fetchHour: 7, itemCount: 0 });
    expect(created.enabled).toBe(true);

    // Duplicate feedUrl -> 409
    const dupRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Duplicate",
        feedUrl: "https://www.custom-eng.blog/feed.xml",
      })
    );
    expect(dupRes.status).toBe(409);

    // SSRF feedUrl -> 403
    const ssrfRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Local SSRF",
        feedUrl: "http://127.0.0.1/feed.xml",
      })
    );
    expect(ssrfRes.status).toBe(403);

    // Update source
    const patchRes = await sourcePatch(
      jsonRequest(`http://localhost/api/news/sources/${created.id}`, "PATCH", {
        name: "Updated Blog",
        enabled: false,
      }),
      idContext(created.id)
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).source).toMatchObject({
      name: "Updated Blog",
      enabled: false,
    });

    // List sources
    const listRes = await sourcesGet(jsonRequest("http://localhost/api/news/sources", "GET"));
    expect((await listRes.json()).sources).toHaveLength(1);

    // Delete source
    const delRes = await sourceDelete(
      jsonRequest(`http://localhost/api/news/sources/${created.id}`, "DELETE"),
      idContext(created.id)
    );
    expect(delRes.status).toBe(200);
    expect(await prisma.newsSource.count()).toBe(0);
  });

  it("syncs enabled RSS sources into draft items, skips dismissed URLs, and isolates feed errors", async () => {
    // The scheduled (CRON_SECRET) run only pulls sources whose fetchIntervalDays has passed
    const createOk = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Custom Eng Blog",
        feedUrl: "https://custom-eng.blog/feed.xml",
      })
    );
    const okSource = (await createOk.json()).source;

    const createBroken = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Broken Feed",
        feedUrl: "https://broken-feed.blog/rss.xml",
      })
    );
    const brokenSource = (await createBroken.json()).source;

    const createLater = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Later Feed",
        feedUrl: "https://custom-eng.blog/later.xml",
        fetchIntervalDays: 3,
      })
    );
    expect(createLater.status).toBe(201);
    const laterSource = (await createLater.json()).source;
    await prisma.newsSource.update({
      where: { id: laterSource.id },
      data: { lastFetchedAt: new Date() },
    });

    await prisma.newsSource.updateMany({ data: { fetchHour: 0 } });
    // Authenticate cron using CRON_SECRET bearer header even when requireWriteAccess would reject
    vi.stubEnv("CRON_SECRET", "super-cron-secret");
    writeAccess.requireWriteAccess.mockResolvedValue(
      new Response("Unauthorized", { status: 401 })
    );

    const firstCron = await cronPost(
      jsonRequest(
        "http://localhost/api/news/cron",
        "POST",
        {},
        { authorization: "Bearer super-cron-secret" }
      )
    );
    expect(firstCron.status).toBe(200);
    const firstSummary = await firstCron.json();
    expect(firstSummary.sourcesProcessed).toBe(2);
    expect(
      firstSummary.results.some((r: { sourceId: string }) => r.sourceId === laterSource.id)
    ).toBe(false);
    expect(firstSummary.totalQueued).toBe(2);
    expect(firstSummary.totalDuplicates).toBe(0);

    // The scheduled run leaves one "cron" history row per pulled source, none for the source not due
    const firstScans = await prisma.newsSourceScan.findMany({ orderBy: { sourceId: "asc" } });
    expect(firstScans).toHaveLength(2);
    expect(firstScans.every((scan) => scan.trigger === "cron")).toBe(true);
    expect(firstScans.find((scan) => scan.sourceId === okSource.id)?.queued).toBe(2);
    expect(firstScans.find((scan) => scan.sourceId === brokenSource.id)?.error).toContain("HTTP 500");
    expect(firstScans.some((scan) => scan.sourceId === laterSource.id)).toBe(false);

    const brokenResult = firstSummary.results.find(
      (r: { sourceId: string }) => r.sourceId === brokenSource.id
    );
    expect(brokenResult.error).toContain("HTTP 500");

    // Verify queued items are in draft status with no source tags, stripped utm_source, and pubDate preserved
    const items = await prisma.newsItem.findMany({ orderBy: { canonicalUrl: "asc" } });
    expect(items).toHaveLength(2);

    // The source list counts the items each source collected
    const listed = await listNewsSources();
    expect(listed.find((src: { id: string }) => src.id === okSource.id)?.itemCount).toBe(2);
    expect(listed.find((src: { id: string }) => src.id === brokenSource.id)?.itemCount).toBe(0);
    expect(items[0].canonicalUrl).toBe("https://custom-eng.blog/posts/post-1");
    expect(items[0].reviewStatus).toBe("draft");
    expect(items[0].origin).toBe("cron");
    expect(items.every(row=>row.ingestStatus==="partial" && row.extractionMethod==="metadata_only")).toBe(true);
    expect(await prisma.ingestJob.count()).toBe(0);
    expect(items[0].sourceId).toBe(okSource.id);
    expect(items[0].publishedAt?.toISOString()).toBe(POST_1_PUBLISHED_AT.toISOString());
    expect(JSON.parse(items[0].tags)).toEqual([]);

    // Subsequent GET /api/news/cron with CRON_SECRET uses stored ETag -> 304 Not Modified
    const cachedGetCron = await cronGet(
      jsonRequest(
        `http://localhost/api/news/cron?sourceId=${encodeURIComponent(okSource.id)}`,
        "GET",
        undefined,
        { authorization: "Bearer super-cron-secret" }
      )
    );
    expect(cachedGetCron.status).toBe(200);
    const cachedSummary = await cachedGetCron.json();
    expect(cachedSummary.totalQueued).toBe(0);
    expect(cachedSummary.results[0].notModified).toBe(true);

    // Dismiss post-1, then clear etag and run POST cron again -> both post-1 (dismissed) and post-2 are duplicates
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await prisma.newsSource.update({
      where: { id: okSource.id },
      data: { etag: null, lastModified: null },
    });
    await newsItemPatch(
      jsonRequest(`http://localhost/api/news/${items[0].id}`, "PATCH", {
        reviewStatus: "dismissed",
      }),
      idContext(items[0].id)
    );

    const secondCron = await cronPost(
      jsonRequest("http://localhost/api/news/cron", "POST", { sourceId: okSource.id })
    );
    expect(secondCron.status).toBe(200);
    const secondSummary = await secondCron.json();
    expect(secondSummary.totalQueued).toBe(0);
    expect(secondSummary.totalDuplicates).toBe(2);
    expect(await prisma.newsItem.count()).toBe(2);

    // History route lists the source's scans newest first, the manual one on top
    const scansRes = await sourceScansGet(
      jsonRequest(`http://localhost/api/news/sources/${okSource.id}/scans`, "GET"),
      idContext(okSource.id)
    );
    expect(scansRes.status).toBe(200);
    const { scans } = await scansRes.json();
    expect(scans[0]).toMatchObject({ trigger: "manual", queued: 0, duplicates: 2, error: null, items: [] });
    expect(scans.at(-1)).toMatchObject({ trigger: "cron", queued: 2 });
    expect(scans.at(-1).items).toHaveLength(2);
    expect(scans.at(-1).items.map((item: { title: string }) => item.title).sort()).toEqual([
      "Bài số 1 từ RSS",
      "Bài số 2 từ RSS",
    ]);
  });

  it("keeps only the latest scans per source and guards the history route", async () => {
    const source = await prisma.newsSource.create({
      data: { name: "History", feedUrl: "https://custom-eng.blog/history.xml", domain: "custom-eng.blog" },
    });
    for (let run = 0; run < NEWS_SOURCE_SCAN_HISTORY_LIMIT + 3; run++) {
      await recordNewsSourceScans(
        [{ sourceId: source.id, sourceName: source.name, queued: run, duplicates: 0, skippedErrors: 0, error: null }],
        "manual_all"
      );
    }
    const kept = await prisma.newsSourceScan.findMany({
      where: { sourceId: source.id },
      orderBy: { createdAt: "desc" },
    });
    expect(kept).toHaveLength(NEWS_SOURCE_SCAN_HISTORY_LIMIT);
    // Rows written in the same millisecond may tie on createdAt, so assert the newest survives, not the order
    expect(Math.max(...kept.map((scan) => scan.queued))).toBe(NEWS_SOURCE_SCAN_HISTORY_LIMIT + 2);

    // Deleting the source removes its history (ON DELETE CASCADE)
    await prisma.newsSource.delete({ where: { id: source.id } });
    expect(await prisma.newsSourceScan.count({ where: { sourceId: source.id } })).toBe(0);

    writeAccess.requireWriteAccess.mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const denied = await sourceScansGet(
      jsonRequest(`http://localhost/api/news/sources/${source.id}/scans`, "GET"),
      idContext(source.id)
    );
    expect(denied.status).toBe(401);
  });

  it("uses NEWS_CRON_MAX_ITEMS_PER_SOURCE when maxItemsPerSource is omitted", async () => {
    const manyItemsXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>Bulk</title>
      ${Array.from({ length: 4 }, (_, i) => `<item><title>Item ${i}</title><link>https://custom-eng.blog/p-${i}</link></item>`).join("")}
      </channel></rss>`;

    vi.stubEnv("NEWS_CRON_MAX_ITEMS_PER_SOURCE", "2");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(manyItemsXml, { status: 200 }))
    );

    const createRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Bulk",
        feedUrl: "https://custom-eng.blog/bulk.xml",
      })
    );
    const source = (await createRes.json()).source;

    const res = await cronPost(
      jsonRequest("http://localhost/api/news/cron", "POST", { sourceId: source.id })
    );
    expect(res.status).toBe(200);
    expect((await res.json()).totalQueued).toBe(2);
  });

  it("skips posts older than the freshness window unless Owner backfills one source", async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toUTCString();
    const mixedAgeXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>Mixed</title>
        <item><title>Fresh</title><link>https://custom-eng.blog/fresh</link><pubDate>${daysAgo(1)}</pubDate></item>
        <item><title>Stale</title><link>https://custom-eng.blog/stale</link><pubDate>${daysAgo(30)}</pubDate></item>
      </channel></rss>`;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(mixedAgeXml, { status: 200 }))
    );

    const createRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Mixed",
        feedUrl: "https://custom-eng.blog/mixed.xml",
      })
    );
    const source = (await createRes.json()).source;

    const firstRes = await cronPost(
      jsonRequest("http://localhost/api/news/cron", "POST", { sourceId: source.id })
    );
    const first = await firstRes.json();
    expect(first.totalQueued).toBe(1);
    expect(first.results[0]).toMatchObject({ queued: 1, skippedStale: 1 });
    expect(first.results[0].skippedOverCap).toBeUndefined();

    // backfillDays needs a single source, so "Quét tất cả" can never pull old posts
    const rejected = await cronPost(
      jsonRequest("http://localhost/api/news/cron", "POST", { backfillDays: 60 })
    );
    expect(rejected.status).toBe(400);

    const backfillRes = await cronPost(
      jsonRequest("http://localhost/api/news/cron", "POST", { sourceId: source.id, backfillDays: 60 })
    );
    const backfill = await backfillRes.json();
    expect(backfill.totalQueued).toBe(1);
    expect(backfill.totalDuplicates).toBe(1);
    expect(backfill.results[0].skippedStale).toBeUndefined();
    expect(
      (await prisma.newsItem.findMany({ select: { canonicalUrl: true } })).map((i) => i.canonicalUrl).sort()
    ).toEqual(["https://custom-eng.blog/fresh", "https://custom-eng.blog/stale"]);
  });

  it("auto-discovers RSS XML from a blog homepage URL on POST and PATCH, rejecting HTML without feeds", async () => {
    const substackHomeHtml = `<!doctype html><html><head>
      <link rel="alternate" type="application/rss+xml" href="/feed" title="Goon" />
    </head><body>Blog</body></html>`;
    const emptyHomeHtml = `<!doctype html><html><head><title>No Feed</title></head><body></body></html>`;
    const atomXml = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Updated Atom</title>
        <entry><title>Hello</title><link rel="alternate" href="https://atom-blog.dev/hello" /></entry>
      </feed>`;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url === "https://goonnguyen.substack.com/") {
          return new Response(substackHomeHtml, {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        if (url === "https://goonnguyen.substack.com/feed") {
          return new Response(SAMPLE_RSS_XML, {
            status: 200,
            headers: { "Content-Type": "application/xml" },
          });
        }
        if (url === "https://atom-blog.dev/") {
          return new Response(emptyHomeHtml, {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        if (url === "https://atom-blog.dev/atom.xml") {
          return new Response(atomXml, {
            status: 200,
            headers: { "Content-Type": "application/atom+xml" },
          });
        }
        if (url === "https://no-rss.example/") {
          return new Response(emptyHomeHtml, {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const createRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Goon Substack",
        feedUrl: "https://goonnguyen.substack.com/",
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).source;
    expect(created.feedUrl).toBe("https://goonnguyen.substack.com/feed");
    expect(created.domain).toBe("goonnguyen.substack.com");

    // Re-adding either the homepage URL or the resolved XML URL hits 409 conflict
    const dupHomeRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Goon Again",
        feedUrl: "https://goonnguyen.substack.com/",
      })
    );
    expect(dupHomeRes.status).toBe(409);

    // HTML page with no discoverable feed returns 400 FEED_NOT_FOUND
    const noFeedRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "No RSS",
        feedUrl: "https://no-rss.example/",
      })
    );
    expect(noFeedRes.status).toBe(400);
    expect((await noFeedRes.json()).code).toBe("FEED_NOT_FOUND");

    // PATCH with a homepage URL also auto-discovers via fallback path (/atom.xml)
    const patchRes = await sourcePatch(
      jsonRequest(`http://localhost/api/news/sources/${created.id}`, "PATCH", {
        feedUrl: "https://atom-blog.dev/",
      }),
      idContext(created.id)
    );
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()).source;
    expect(updated.feedUrl).toBe("https://atom-blog.dev/atom.xml");
    expect(updated.domain).toBe("atom-blog.dev");
  });

  it("purges dismissed items older than 14 days during scheduled cron, preserves provenance, and blocks RSS re-ingest", async () => {
    vi.stubEnv("CRON_SECRET", "super-cron-secret");
    const sourceRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Custom Eng Blog",
        feedUrl: "https://custom-eng.blog/feed.xml",
      })
    );
    const source = (await sourceRes.json()).source;
    await prisma.newsSource.updateMany({ data: { fetchHour: 0 } });

    const now = Date.now();
    const oldDismissedAt = new Date(now - 15 * 86_400_000);
    const recentDismissedAt = new Date(now - 5 * 86_400_000);

    const roadmap = await prisma.roadmap.create({ data: { slug: "sec", title: "Security" } });
    const lesson = await prisma.roadmapItem.create({
      data: { roadmapId: roadmap.id, slug: "sec-1", title: "Sec 1", status: "target" },
    });

    const expiredCron = await prisma.newsItem.create({
      data: {
        sourceUrl: "https://custom-eng.blog/posts/post-1",
        canonicalUrl: "https://custom-eng.blog/posts/post-1",
        domain: "custom-eng.blog",
        platform: "article",
        origin: "cron",
        sourceId: source.id,
        title: "Old dismissed cron post",
        reviewStatus: "dismissed",
        dismissedAt: oldDismissedAt,
      },
    });
    await prisma.knowledgeProvenance.create({
      data: {
        lessonId: lesson.id,
        claimRefKey: "claim-keep-1",
        newsItemId: expiredCron.id,
        sourceName: "Custom Eng Blog",
        sourceUrl: expiredCron.canonicalUrl,
        sourceTitle: expiredCron.title,
        excerpt: "Keep provenance after purge",
        authorType: "ai_generated",
        collectedAt: expiredCron.createdAt,
      },
    });

    const recentDismissed = await prisma.newsItem.create({
      data: {
        sourceUrl: "https://custom-eng.blog/posts/post-2",
        canonicalUrl: "https://custom-eng.blog/posts/post-2",
        domain: "custom-eng.blog",
        platform: "article",
        origin: "cron",
        sourceId: source.id,
        title: "Recent dismissed cron post",
        reviewStatus: "dismissed",
        dismissedAt: recentDismissedAt,
      },
    });

    const cronRes = await cronGet(
      jsonRequest("http://localhost/api/news/cron", "GET", undefined, {
        authorization: "Bearer super-cron-secret",
      })
    );
    expect(cronRes.status).toBe(200);
    const summary = await cronRes.json();
    expect(summary.purgedDismissed).toBe(1);
    // post-1 in RSS XML was skipped via tombstone, post-2 already exists -> 0 queued
    expect(summary.totalQueued).toBe(0);
    expect(summary.totalDuplicates).toBe(2);

    expect(await prisma.newsItem.findUnique({ where: { id: expiredCron.id } })).toBeNull();
    expect(await prisma.newsItem.findUnique({ where: { id: recentDismissed.id } })).not.toBeNull();
    // KnowledgeProvenance survives with newsItemId = null
    const prov = await prisma.knowledgeProvenance.findUniqueOrThrow({
      where: { claimRefKey: "claim-keep-1" },
    });
    expect(prov.newsItemId).toBeNull();
    expect(await prisma.newsDismissedTombstone.count()).toBe(1);
  });

  it("preserves lastFetchedAt when a source fails so multi-day sources retry on the next cron run, and accepts quoted/lowercase bearer CRON_SECRET", async () => {
    vi.stubEnv("CRON_SECRET", '"super-cron-secret"');
    writeAccess.requireWriteAccess.mockResolvedValue(
      new Response("Unauthorized", { status: 401 })
    );

    const createRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Weekly Flaky Feed",
        feedUrl: "https://broken-feed.blog/rss.xml",
        fetchIntervalDays: 7,
      })
    );
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    const createdRes = createRes.status === 201 ? createRes : await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Weekly Flaky Feed",
        feedUrl: "https://broken-feed.blog/rss.xml",
        fetchIntervalDays: 7,
      })
    );
    const flakySource = (await createdRes.json()).source;
    await prisma.newsSource.updateMany({ data: { fetchHour: 0 } });
    writeAccess.requireWriteAccess.mockResolvedValue(
      new Response("Unauthorized", { status: 401 })
    );

    const cronRes1 = await cronGet(
      jsonRequest("http://localhost/api/news/cron", "GET", undefined, {
        authorization: "bearer super-cron-secret",
      })
    );
    expect(cronRes1.status).toBe(200);
    const afterFail = await prisma.newsSource.findUniqueOrThrow({
      where: { id: flakySource.id },
    });
    expect(afterFail.lastFetchedAt).toBeNull();
    expect(afterFail.lastError).toContain("HTTP 500");

    const cronRes2 = await cronGet(
      jsonRequest("http://localhost/api/news/cron", "GET", undefined, {
        authorization: "Bearer 'super-cron-secret'",
      })
    );
    expect(cronRes2.status).toBe(200);
    expect((await cronRes2.json()).sourcesProcessed).toBe(1);
  });

  it("filters prereleases on GitHub releases.atom, falls back to stable Releases API, and hydrates live titles in scan history", async () => {
    const canaryPublishedAt = new Date(Date.now() - 86_400_000).toISOString();
    const stablePublishedAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const canaryAtom = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Release notes from next.js</title>
        <entry>
          <title>v16.5.0-canary.76</title>
          <link rel="alternate" href="https://github.com/vercel/next.js/releases/tag/v16.5.0-canary.76" />
          <updated>${canaryPublishedAt}</updated>
        </entry>
      </feed>`;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url === "https://github.com/vercel/next.js/releases.atom") {
          return new Response(canaryAtom, {
            status: 200,
            headers: { "Content-Type": "application/atom+xml" },
          });
        }
        if (url.startsWith("https://api.github.com/repos/vercel/next.js/releases")) {
          return new Response(
            JSON.stringify([
              {
                tag_name: "v16.5.0-canary.76",
                name: "v16.5.0-canary.76",
                html_url: "https://github.com/vercel/next.js/releases/tag/v16.5.0-canary.76",
                draft: false,
                prerelease: true,
                published_at: canaryPublishedAt,
              },
              {
                tag_name: "v16.4.6",
                name: "v16.4.6",
                html_url: "https://github.com/vercel/next.js/releases/tag/v16.4.6",
                draft: false,
                prerelease: false,
                published_at: stablePublishedAt,
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const createRes = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Release notes from next.js",
        feedUrl: "https://github.com/vercel/next.js/releases.atom",
      })
    );
    expect(createRes.status).toBe(201);
    const source = (await createRes.json()).source;

    const syncRes = await cronPost(
      jsonRequest("http://localhost/api/news/cron", "POST", { sourceId: source.id })
    );
    expect(syncRes.status).toBe(200);
    const summary = await syncRes.json();
    expect(summary.totalQueued).toBe(1);

    const queuedItem = await prisma.newsItem.findFirstOrThrow({ where: { sourceId: source.id } });
    expect(queuedItem.canonicalUrl).toBe("https://github.com/vercel/next.js/releases/tag/v16.4.6");

    // Simulate worker updating the NewsItem title after summarization
    await prisma.newsItem.update({
      where: { id: queuedItem.id },
      data: { title: "Next.js 16.4.6: Vá lỗi bảo mật và tối ưu Turbopack" },
    });

    const scansRes = await sourceScansGet(
      jsonRequest(`http://localhost/api/news/sources/${source.id}/scans`, "GET"),
      idContext(source.id)
    );
    expect(scansRes.status).toBe(200);
    const { scans } = await scansRes.json();
    expect(scans).toHaveLength(1);
    expect(scans[0].items).toEqual([
      {
        id: queuedItem.id,
        title: "Next.js 16.4.6: Vá lỗi bảo mật và tối ưu Turbopack",
        url: "https://github.com/vercel/next.js/releases/tag/v16.4.6",
      },
    ]);
  });

  it("caps initial background sync at NEWS_INITIAL_SYNC_MAX_ITEMS and prioritizes least-recently-fetched sources before timeout", async () => {
    const eightItemsXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>Busy Blog</title>
      ${Array.from({ length: 8 }, (_, i) => `<item><title>Post ${i}</title><link>https://custom-eng.blog/init-${i}</link><pubDate>${POST_1_PUBLISHED_AT.toUTCString()}</pubDate></item>`).join("")}
      </channel></rss>`;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(eightItemsXml, { status: 200, headers: { "Content-Type": "application/rss+xml" } }))
    );

    const disabledTasks: Array<() => unknown> = [];
    scheduleInitialNewsSourceSync({ id: "disabled-id", enabled: false }, (task) => disabledTasks.push(task));
    expect(disabledTasks).toHaveLength(0);

    const createFresh = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Busy Blog",
        feedUrl: "https://custom-eng.blog/busy.xml",
      })
    );
    const freshSource = (await createFresh.json()).source;
    const scheduledTasks: Array<() => unknown> = [];
    scheduleInitialNewsSourceSync(freshSource, (task) => scheduledTasks.push(task));
    expect(scheduledTasks).toHaveLength(1);
    await scheduledTasks[0]();
    expect(await prisma.newsItem.count({ where: { sourceId: freshSource.id } })).toBe(NEWS_INITIAL_SYNC_MAX_ITEMS);

    const createNeverFetched = await sourcesPost(
      jsonRequest("http://localhost/api/news/sources", "POST", {
        name: "Never Fetched Newer Source",
        feedUrl: "https://custom-eng.blog/newer.xml",
      })
    );
    const neverFetchedSource = (await createNeverFetched.json()).source;

    const budgeted = await syncNewsSourcesCron({
      timeBudgetMs: 0,
    });
    expect(budgeted.results[0]?.sourceId).toBe(neverFetchedSource.id);
    expect(budgeted.results[0]?.queued).toBeGreaterThan(0);
    expect(budgeted.results[1]?.sourceId).toBe(freshSource.id);
    expect(budgeted.results[1]?.error).toContain("[TIMEOUT]");
  });
});
