// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { markNewsItemsAsRead, queryNewsFeed } from "@/lib/news/queries";

const BASE_TIME = Date.parse("2026-11-01T00:00:00.000Z");

async function cleanNewsTables() {
  await prisma.knowledgeProvenance.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
  await prisma.newsDismissedTombstone.deleteMany();
  await prisma.ingestJob.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
}

interface SeedRow {
  index: number;
  title?: string;
  tags?: string[];
  origin?: "cron" | "share" | "manual";
}

/** Higher index = newer item. */
async function seedItems(rows: SeedRow[]) {
  await prisma.newsItem.createMany({
    data: rows.map(({ index, title, tags, origin }) => ({
      sourceUrl: `https://github.com/seed/item-${index}`,
      canonicalUrl: `https://github.com/seed/item-${index}`,
      domain: "github.com",
      platform: "article",
      origin: origin ?? "cron",
      title: title ?? `Bản tin số ${index}`,
      tags: JSON.stringify(tags ?? ["general"]),
      reviewStatus: "published",
      readState: "unread",
      ingestStatus: "ready",
      createdAt: new Date(BASE_TIME + index * 60_000),
    })),
  });
}

describe("queryNewsFeed filtering beyond the newest 500 rows", () => {
  beforeEach(async () => {
    await cleanNewsTables();
  });

  afterAll(async () => {
    await cleanNewsTables();
    await prisma.$disconnect();
  });

  it("finds the oldest item by a rare tag and by a search query", async () => {
    await seedItems([
      { index: 0, title: "Hướng dẫn Đồng bộ Turso hiếm gặp", tags: ["turso"] },
      ...Array.from({ length: 520 }, (_, i) => ({ index: i + 1 })),
    ]);

    const byTag = await queryNewsFeed({ view: "all", tag: "turso", limit: 10 });
    expect(byTag.items.map((item) => item.title)).toEqual(["Hướng dẫn Đồng bộ Turso hiếm gặp"]);

    // Query without diacritics still matches the Vietnamese title
    const byQuery = await queryNewsFeed({ view: "all", q: "dong bo turso", limit: 10 });
    expect(byQuery.items.map((item) => item.title)).toEqual(["Hướng dẫn Đồng bộ Turso hiếm gặp"]);
  });

  it("matches a tag only as a whole element, not as a substring", async () => {
    await seedItems([
      { index: 1, tags: ["ai"] },
      { index: 2, tags: ["airflow"] },
    ]);

    const result = await queryNewsFeed({ view: "all", tag: "ai", limit: 10 });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].tags).toEqual(["ai"]);
  });

  it("splits items into all, inbox and done views with matching counts", async () => {
    await seedItems([
      { index: 1, title: "Bài chờ xử lý", origin: "share" },
      { index: 2, title: "Bài cron chờ duyệt" },
      { index: 3, title: "Bài để sau", origin: "manual" },
      { index: 4, title: "Bài đã bỏ qua", origin: "share" },
    ]);
    await prisma.newsItem.updateMany({
      where: { title: "Bài cron chờ duyệt" },
      data: { reviewStatus: "draft" },
    });
    await prisma.newsItem.updateMany({ where: { title: "Bài để sau" }, data: { isSaved: true } });
    await prisma.newsItem.updateMany({
      where: { title: "Bài đã bỏ qua" },
      data: { reviewStatus: "dismissed" },
    });

    const titlesOf = async (view: "all" | "inbox" | "saved" | "dismissed" | "done") =>
      (await queryNewsFeed({ view, limit: 10 })).items.map((item) => item.title);

    expect(await titlesOf("inbox")).toEqual(["Bài cron chờ duyệt", "Bài chờ xử lý"]);
    expect(await titlesOf("saved")).toEqual(["Bài để sau"]);
    expect(await titlesOf("dismissed")).toEqual(["Bài đã bỏ qua"]);
    expect(await titlesOf("done")).toEqual(["Bài đã bỏ qua", "Bài để sau"]);
    expect(await titlesOf("all")).toHaveLength(4);

    const { counts, hasMore } = await queryNewsFeed({ view: "inbox", limit: 1 });
    expect(counts.total).toBe(4);
    expect(counts.inbox).toBe(2);
    expect(counts.saved).toBe(1);
    expect(counts.dismissed).toBe(1);
    expect(counts.done).toBe(2);
    expect(hasMore).toBe(true);
  });

  it("puts older curated items before newer cron items when sorting curated_first", async () => {
    await seedItems([
      { index: 0, title: "Bài share cũ nhất", origin: "share" },
      { index: 1, title: "Bài manual cũ", origin: "manual" },
      ...Array.from({ length: 520 }, (_, i) => ({ index: i + 2, origin: "cron" as const })),
    ]);

    const result = await queryNewsFeed({ view: "all", sort: "curated_first", limit: 5 });
    expect(result.items.map((item) => item.title)).toEqual([
      "Bài manual cũ",
      "Bài share cũ nhất",
      "Bản tin số 521",
      "Bản tin số 520",
      "Bản tin số 519",
    ]);
  });

  it("separates saved from savedArchived and hydrates linkedLessons on archived items", async () => {
    const roadmap = await prisma.roadmap.create({
      data: { slug: "rag-arch", title: "RAG Architecture" },
    });
    const lesson = await prisma.roadmapItem.create({
      data: {
        roadmapId: roadmap.id,
        slug: "hybrid-rag",
        title: "Hybrid RAG Search",
        status: "target",
      },
    });
    const archivedTime = new Date("2026-11-28T10:00:00Z");

    await seedItems([
      { index: 1, title: "Bài chờ process tuần", origin: "share" },
      { index: 2, title: "Bài đã nén kèm Lesson", origin: "manual" },
      { index: 3, title: "Bài tham khảo nén thuần", origin: "share" },
    ]);
    await prisma.newsItem.updateMany({
      where: { title: "Bài chờ process tuần" },
      data: { isSaved: true },
    });
    await prisma.newsItem.updateMany({
      where: { title: "Bài đã nén kèm Lesson" },
      data: {
        isSaved: true,
        archivedAt: archivedTime,
        compactSummary: "Tóm tắt gọn 2 dòng cho Hybrid RAG.",
      },
    });
    await prisma.newsItem.updateMany({
      where: { title: "Bài tham khảo nén thuần" },
      data: {
        isSaved: true,
        archivedAt: new Date(archivedTime.getTime() + 1000),
        compactSummary: "Ghi chú tham khảo UI.",
      },
    });

    const linkedRow = await prisma.newsItem.findFirstOrThrow({
      where: { title: "Bài đã nén kèm Lesson" },
    });
    await prisma.knowledgeProvenance.create({
      data: {
        lessonId: lesson.id,
        claimRefKey: "claim-arch-1",
        newsItemId: linkedRow.id,
        sourceName: "github.com",
        sourceUrl: linkedRow.canonicalUrl,
        sourceTitle: linkedRow.title,
        excerpt: "Excerpt test",
        authorType: "ai_generated",
        collectedAt: linkedRow.createdAt,
      },
    });

    const savedFeed = await queryNewsFeed({ view: "saved", limit: 10 });
    expect(savedFeed.items.map((item) => item.title)).toEqual(["Bài chờ process tuần"]);
    expect(savedFeed.counts.saved).toBe(1);
    expect(savedFeed.counts.savedArchived).toBe(2);
    expect(savedFeed.counts.done).toBe(3);

    const linked = await queryNewsFeed({ view: "savedArchived", shelf: "linked", limit: 1 });
    expect(linked.items.map((item) => item.id)).toEqual([linkedRow.id]);
    const unlinked = await queryNewsFeed({ view: "savedArchived", shelf: "unlinked", limit: 1 });
    expect(unlinked.items.map((item) => item.title)).toEqual(["Bài tham khảo nén thuần"]);
    const archivedFeed = await queryNewsFeed({ view: "savedArchived", limit: 10 });
    expect(archivedFeed.items.map((item) => item.title)).toEqual([
      "Bài tham khảo nén thuần",
      "Bài đã nén kèm Lesson",
    ]);
    expect(archivedFeed.items[0].linkedLessons).toEqual([]);
    expect(archivedFeed.items[1].compactSummary).toBe("Tóm tắt gọn 2 dòng cho Hybrid RAG.");
    expect(archivedFeed.items[1].linkedLessons).toEqual([
      {
        lessonId: lesson.id,
        statementCount: 1,
        lessonSlug: "hybrid-rag",
        roadmapSlug: "rag-arch",
        title: "Hybrid RAG Search",
      },
    ]);
    const other = await prisma.roadmapItem.create({
      data: {
        roadmapId: roadmap.id,
        slug: "second",
        title: "Second",
        status: "target",
      },
    });
    const original = await prisma.knowledgeProvenance.findFirstOrThrow({
      where: { newsItemId: linkedRow.id },
    });
    await prisma.knowledgeProvenance.createMany({
      data: [lesson.id, other.id].map((lessonId, index) => ({
        ...original,
        id: crypto.randomUUID(),
        lessonId,
        claimRefKey: "more-" + index,
      })),
    });
    const expanded = await queryNewsFeed({ view: "savedArchived", shelf: "linked" });
    expect(expanded.items[0].linkedLessons).toHaveLength(2);
    expect(expanded.items[0].linkedLessons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ lessonId: lesson.id, statementCount: 2 }),
        expect.objectContaining({ lessonId: other.id, statementCount: 1 }),
      ])
    );
  });

  it("supports cursor pagination, sourceId, ingestStatus, and published_desc sorting", async () => {
    const src = await prisma.newsSource.create({
      data: {
        name: "Anthropic",
        feedUrl: "https://anthropic.com/rss.xml",
        domain: "anthropic.com",
      },
    });
    await seedItems([
      { index: 1, title: "Tin 1" },
      { index: 2, title: "Tin 2" },
      { index: 3, title: "Tin 3" },
    ]);
    await prisma.newsItem.updateMany({
      where: { title: "Tin 1" },
      data: { sourceId: src.id, publishedAt: new Date("2026-12-03T10:00:00Z") },
    });
    await prisma.newsItem.updateMany({
      where: { title: "Tin 2" },
      data: { ingestStatus: "partial", publishedAt: new Date("2026-12-01T10:00:00Z") },
    });

    const page1 = await queryNewsFeed({ view: "all", limit: 2 });
    expect(page1.items.map((i) => i.title)).toEqual(["Tin 3", "Tin 2"]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBeTruthy();

    const page2 = await queryNewsFeed({ view: "all", limit: 2, cursor: page1.nextCursor! });
    expect(page2.items.map((i) => i.title)).toEqual(["Tin 1"]);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();

    const bySource = await queryNewsFeed({ view: "all", sourceId: src.id, limit: 10 });
    expect(bySource.items.map((i) => i.title)).toEqual(["Tin 1"]);

    const byStatus = await queryNewsFeed({ view: "all", ingestStatus: "partial", limit: 10 });
    expect(byStatus.items.map((i) => i.title)).toEqual(["Tin 2"]);

    const byPublished = await queryNewsFeed({ view: "all", sort: "published_desc", limit: 10 });
    expect(byPublished.items[0].title).toBe("Tin 1");

    const nextSource2 = await prisma.newsSource.create({
      data: {
        name: "Next.js Releases",
        feedUrl: "https://github.com/vercel/next.js/releases.atom",
        domain: "github.com",
        defaultTopicSlug: "nextjs",
      },
    });
    await prisma.newsSource.update({
      where: { id: src.id },
      data: { defaultTopicSlug: "nextjs" },
    });
    await prisma.newsItem.updateMany({
      where: { title: "Tin 3" },
      data: { sourceId: nextSource2.id },
    });

    const byTopic = await queryNewsFeed({ view: "all", topicSlug: "nextjs", limit: 10 });
    expect(byTopic.items.map((i) => i.title)).toEqual(["Tin 3", "Tin 1"]);

    const emptyTopic = await queryNewsFeed({ view: "all", topicSlug: "unknown-topic", limit: 10 });
    expect(emptyTopic.items).toEqual([]);
    expect(emptyTopic.topicCounts).toEqual({ nextjs: 2 });

    await prisma.newsItem.updateMany({
      where: { title: "Tin 3" },
      data: { summaryMeta: JSON.stringify({ signalLevel: "high", whyItMatters: "Quan trọng" }) },
    });
    await prisma.newsItem.updateMany({
      where: { title: "Tin 2" },
      data: { summaryMeta: JSON.stringify({ signalLevel: "low" }) },
    });

    const highOnly = await queryNewsFeed({ view: "all", signalLevel: "high", limit: 10 });
    expect(highOnly.items.map((i) => i.title)).toEqual(["Tin 3"]);
    expect(highOnly.topicCounts).toEqual({ nextjs: 1 });

    const markedCount = await markNewsItemsAsRead({ view: "all", topicSlug: "nextjs" });
    expect(markedCount).toBe(2);
    const remainingUnread = await prisma.newsItem.findMany({
      where: { readState: "unread" },
      select: { title: true },
    });
    expect(remainingUnread.map((r) => r.title)).toEqual(["Tin 2"]);
  });
});
