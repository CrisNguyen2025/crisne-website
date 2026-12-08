// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

const ragReindex = vi.hoisted(() => ({ notifyRoadmapChanged: vi.fn() }));
vi.mock("@/lib/roadmap/rag-reindex", () => ragReindex);

const langfuseMock = vi.hoisted(() => ({ createDraftEditScore: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/ai/langfuse", () => langfuseMock);

import { prisma } from "@/lib/prisma";
import { POST as archivePost } from "@/app/api/news/archive/route";
import { POST as matchBatchPost } from "@/app/api/news/match-batch/route";
import { POST as processBatchPost } from "@/app/api/news/process-batch/route";
import { extractProvenanceKeys } from "@/lib/provenance/markers";

const jsonReq = (url: string, body: unknown) =>
  new NextRequest(url, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });

async function cleanAll() {
  await prisma.knowledgeRelation.deleteMany();
  await prisma.knowledgeProvenance.deleteMany();
  await prisma.ingestJob.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
}

async function seedTwoSavedItems() {
  const roadmap = await prisma.roadmap.create({ data: { slug: "rag", title: "RAG" } });
  const relatedLesson = await prisma.roadmapItem.create({
    data: { roadmapId: roadmap.id, slug: "bm25-base", title: "BM25 Base", status: "known" },
  });
  const source = await prisma.newsSource.create({
    data: { name: "Anthropic", feedUrl: "https://anthropic.com/rss.xml", domain: "anthropic.com" },
  });
  const itemA = await prisma.newsItem.create({
    data: {
      sourceUrl: "https://anthropic.com/contextual-rag",
      canonicalUrl: "https://anthropic.com/contextual-rag",
      domain: "anthropic.com",
      platform: "article",
      origin: "share",
      sourceId: source.id,
      title: "Contextual Retrieval",
      tldr: "Gắn tiền tố ngữ cảnh trước khi chunk.",
      takeaways: JSON.stringify(["Giảm 49% lỗi mất ngữ cảnh."]),
      tags: JSON.stringify(["rag"]),
      ingestStatus: "ready",
      reviewStatus: "published",
      isSaved: true,
    },
  });
  const itemB = await prisma.newsItem.create({
    data: {
      sourceUrl: "https://youtube.com/watch?v=fold1",
      canonicalUrl: "https://youtube.com/watch?v=fold1",
      domain: "youtube.com",
      platform: "youtube",
      origin: "manual",
      title: "Max-Passage Chunk Folding",
      tldr: "Fold điểm chunk về Lesson cha.",
      takeaways: JSON.stringify(["Lấy pool x3 rồi fold theo max score."]),
      tags: JSON.stringify(["retrieval"]),
      ingestStatus: "ready",
      reviewStatus: "published",
      isSaved: true,
    },
  });
  return { roadmap, relatedLesson, itemA, itemB };
}

describe("batch news processing routes (/process-batch, /archive, /match-batch)", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await cleanAll();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await cleanAll();
    await prisma.$disconnect();
  });

  it("rejects unauthorized callers across all three batch routes", async () => {
    writeAccess.requireWriteAccess.mockResolvedValue(new Response("Unauthorized", { status: 401 }));

    const [pRes, aRes, mRes] = await Promise.all([
      processBatchPost(jsonReq("http://localhost/api/news/process-batch", {})),
      archivePost(jsonReq("http://localhost/api/news/archive", {})),
      matchBatchPost(jsonReq("http://localhost/api/news/match-batch", {})),
    ]);
    expect([pRes.status, aRes.status, mRes.status]).toEqual([401, 401, 401]);
  });

  it("synthesizes multiple Saved NewsItems into one Lesson with provenance, relations, and archivedAt", async () => {
    const { relatedLesson, itemA, itemB } = await seedTwoSavedItems();

    const res = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "create_lesson",
        roadmapSlug: "rag",
        section: "Retrieval",
        title: "Contextual Chunking & Folding",
        status: "learning",
        relatedLessonIds: [relatedLesson.id],
        sources: [
          {
            newsItemId: itemA.id,
            compactSummary: "Tiền tố ngữ cảnh cho chunk giúp giảm miss.",
            statements: [
              {
                text: "Gắn 50–80 token ngữ cảnh trước khi embed.",
                excerpt: "Giảm 49% lỗi mất ngữ cảnh.",
                authorType: "ai_assisted",
              },
            ],
          },
          {
            newsItemId: itemB.id,
            statements: [
              {
                text: "Lấy pool x3 rồi fold theo max score.",
                excerpt: "Lấy pool x3 rồi fold theo max score.",
                authorType: "ai_generated",
              },
            ],
          },
        ],
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.provenanceCount).toBe(2);
    expect(body.archivedCount).toBe(2);

    const createdLesson = await prisma.roadmapItem.findUniqueOrThrow({
      where: { id: body.lesson.id },
    });
    expect(createdLesson.status).toBe("learning");
    expect(createdLesson.section).toBe("Retrieval");
    expect(extractProvenanceKeys(createdLesson.content)).toHaveLength(2);

    const provenances = await prisma.knowledgeProvenance.findMany({
      where: { lessonId: createdLesson.id },
    });
    expect(provenances.map((p) => p.newsItemId).sort()).toEqual([itemA.id, itemB.id].sort());

    const relations = await prisma.knowledgeRelation.findMany();
    expect(relations).toHaveLength(1);

    const [archivedA, archivedB] = await Promise.all([
      prisma.newsItem.findUniqueOrThrow({ where: { id: itemA.id } }),
      prisma.newsItem.findUniqueOrThrow({ where: { id: itemB.id } }),
    ]);
    expect(archivedA.archivedAt).not.toBeNull();
    expect(archivedA.compactSummary).toBe("Tiền tố ngữ cảnh cho chunk giúp giảm miss.");
    expect(archivedB.archivedAt).not.toBeNull();
    expect(archivedB.compactSummary).toBe("Fold điểm chunk về Lesson cha.");
    expect(ragReindex.notifyRoadmapChanged).toHaveBeenCalledTimes(1);
  });

  it("supports append_to_lesson and blocks re-integrating the same NewsItem into the same Lesson", async () => {
    const { relatedLesson, itemA, itemB } = await seedTwoSavedItems();

    const okRes = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "append_to_lesson",
        lessonId: relatedLesson.id,
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              { text: "Ý bổ sung 1.", excerpt: "Ý bổ sung 1.", authorType: "ai_generated" },
            ],
          },
        ],
      })
    );
    expect(okRes.status).toBe(201);

    const dupRes = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "append_to_lesson",
        lessonId: relatedLesson.id,
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              { text: "Ý trùng.", excerpt: "Ý trùng.", authorType: "ai_generated" },
            ],
          },
          {
            newsItemId: itemB.id,
            statements: [
              { text: "Ý B.", excerpt: "Ý B.", authorType: "ai_generated" },
            ],
          },
        ],
      })
    );
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).code).toBe("ALREADY_INTEGRATED");
  });

  it("archives reference-only items in POST /api/news/archive without creating Lessons or KnowledgeRelations", async () => {
    const { itemA, itemB } = await seedTwoSavedItems();

    const res = await archivePost(
      jsonReq("http://localhost/api/news/archive", {
        items: [
          { newsItemId: itemA.id, compactSummary: "  Ghi chú nhanh tham khảo  " },
          { newsItemId: itemB.id },
        ],
      })
    );
    expect(res.status).toBe(200);
    expect((await res.json()).archivedCount).toBe(2);

    const updatedA = await prisma.newsItem.findUniqueOrThrow({ where: { id: itemA.id } });
    const updatedB = await prisma.newsItem.findUniqueOrThrow({ where: { id: itemB.id } });
    expect(updatedA.archivedAt).not.toBeNull();
    expect(updatedA.compactSummary).toBe("Ghi chú nhanh tham khảo");
    expect(updatedB.archivedAt).not.toBeNull();
    expect(updatedB.compactSummary).toBe("Fold điểm chunk về Lesson cha.");
    expect(await prisma.knowledgeRelation.count()).toBe(0);
    expect(ragReindex.notifyRoadmapChanged).not.toHaveBeenCalled();

    // Refuses dismissed items
    await prisma.newsItem.update({
      where: { id: itemA.id },
      data: { reviewStatus: "dismissed" },
    });
    const conflictRes = await archivePost(
      jsonReq("http://localhost/api/news/archive", { items: [{ newsItemId: itemA.id }] })
    );
    expect(conflictRes.status).toBe(409);
  });

  it("matches a batch of news items via Abot /internal/match-lessons and returns partial failures cleanly", async () => {
    const { itemA, itemB } = await seedTwoSavedItems();

    const unconfRes = await matchBatchPost(
      jsonReq("http://localhost/api/news/match-batch", { newsItemIds: [itemA.id] })
    );
    expect(unconfRes.status).toBe(503);

    vi.stubEnv("RAG_SERVICE_URL", "http://rag.internal:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "secret-key");

    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith("/internal/match-lessons-batch")) {
        return new Response("Not Found", { status: 404 });
      }
      const payload = JSON.parse(String(init?.body ?? "{}")) as { title?: string };
      if (payload.title === itemA.title) {
        return new Response(
          JSON.stringify({
            suggested_topic_slug: "rag",
            suggested_topic_title: "RAG",
            suggested_section: "Retrieval",
            matches: [
              {
                lesson_id: "l-1",
                lesson_slug: "bm25-base",
                title: "BM25 Base",
                topic_slug: "rag",
                topic_title: "RAG",
                section: "Retrieval",
                score: 0.89,
                duplicate_warning: false,
                version_update_hint: false,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("Upstream fail", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await matchBatchPost(
      jsonReq("http://localhost/api/news/match-batch", {
        newsItemIds: [itemA.id, itemB.id],
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.results[itemA.id].suggestedTopicSlug).toBe("rag");
    expect(data.results[itemA.id].matches[0].lessonId).toBe("l-1");
    expect(data.failedIds).toEqual([itemB.id]);

    // Accepts batches over 20 items (up to 50) without 400 Validation failed
    const batch25Ids = [itemA.id, ...Array.from({ length: 24 }, (_, idx) => `missing-${idx + 1}`)];
    const batch25Res = await matchBatchPost(
      jsonReq("http://localhost/api/news/match-batch", { newsItemIds: batch25Ids })
    );
    expect(batch25Res.status).toBe(200);
  });

  it("attaches suggestedNewGroup for weak/unmatched items in /api/news/match-batch", async () => {
    const { itemA } = await seedTwoSavedItems();
    vi.stubEnv("RAG_SERVICE_URL", "http://rag.internal:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "secret-key");

    const fetchMock = vi.fn(async (url: string | URL) => {
      if (String(url).endsWith("/internal/match-lessons-batch")) {
        return new Response("Not Found", { status: 404 });
      }
      if (String(url).endsWith("/internal/suggest-news-groups")) {
        return new Response(
          JSON.stringify({
            groups_by_item_id: {
              [itemA.id]: {
                kind: "new_section",
                group_key: "sec:rag:contextual-retrieval",
                group_label: "RAG › Contextual Retrieval",
                topic_slug: "rag",
                topic_title: "RAG",
                section: "Contextual Retrieval",
              },
            },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          suggested_topic_slug: null,
          suggested_topic_title: null,
          suggested_section: null,
          matches: [],
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await matchBatchPost(
      jsonReq("http://localhost/api/news/match-batch", { newsItemIds: [itemA.id] })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.results[itemA.id].suggestedNewGroup).toEqual({
      kind: "new_section",
      groupKey: "sec:rag:contextual-retrieval",
      groupLabel: "RAG › Contextual Retrieval",
      topicSlug: "rag",
      topicTitle: "RAG",
      section: "Contextual Retrieval",
    });
  });

  it("creates a brand-new Topic inline when process-batch receives newTopicTitle", async () => {
    const { itemA } = await seedTwoSavedItems();
    const res = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "create_lesson",
        newTopicTitle: "AI Evals",
        section: "LLM Judge",
        title: "Rubric Evaluation",
        status: "target",
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              { text: "Dùng rubric nhị phân ổn định hơn.", excerpt: "Binary rubric.", authorType: "ai_assisted" },
            ],
          },
        ],
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.lesson.roadmapSlug).toBe("ai-evals");
    const createdTopic = await prisma.roadmap.findUnique({ where: { slug: "ai-evals" } });
    expect(createdTopic?.title).toBe("AI Evals");
    expect(ragReindex.notifyRoadmapChanged).toHaveBeenCalledTimes(1);
  });

  it("prefers Abot /internal/match-lessons-batch in a single request when supported", async () => {
    const { itemA, itemB } = await seedTwoSavedItems();
    vi.stubEnv("RAG_SERVICE_URL", "http://rag.internal:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "secret-key");

    const fetchMock = vi.fn(async (url: string | URL) => {
      if (String(url).endsWith("/internal/match-lessons-batch")) {
        return new Response(
          JSON.stringify({
            results: {
              [itemA.id]: {
                suggested_topic_slug: "rag",
                suggested_topic_title: "RAG",
                suggested_section: "Retrieval",
                confidence: 0.91,
                recommended_action: "create_in_section",
                match_reason: "Khớp mục Retrieval.",
                suggested_lesson_title: "Contextual Retrieval",
                matches: [],
              },
              [itemB.id]: {
                suggested_topic_slug: null,
                suggested_topic_title: null,
                suggested_section: null,
                confidence: 0.0,
                recommended_action: "archive_reference",
                match_reason: "Chưa khớp K-Hub.",
                matches: [],
              },
            },
            failed_ids: [],
          }),
          { status: 200 }
        );
      }
      return new Response("Unexpected legacy call", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await matchBatchPost(
      jsonReq("http://localhost/api/news/match-batch", {
        newsItemIds: [itemA.id, itemB.id],
      })
    );
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const data = await res.json();
    expect(data.results[itemA.id].recommendedAction).toBe("create_in_section");
    expect(data.results[itemA.id].confidence).toBe(0.91);
    expect(data.results[itemB.id].recommendedAction).toBe("archive_reference");
  });

  it("inserts draft into target H2, creates Provenance only for used statements, and records editRatio score", async () => {
    const { roadmap, itemA, itemB } = await seedTwoSavedItems();
    const targetLesson = await prisma.roadmapItem.create({
      data: {
        roadmapId: roadmap.id,
        slug: "rag-architecture",
        title: "RAG Architecture",
        status: "target",
        content:
          '<h2>Tổng quan</h2><p>Giới thiệu.</p><h2>Kiến trúc</h2><p>Ý cũ.<span data-provenance-ref="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"></span></p><h2>Ví dụ</h2><p>Minh hoạ.</p>',
      },
    });

    const res = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "append_to_lesson",
        lessonId: targetLesson.id,
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              {
                statementId: "S1",
                text: "Giảm 49% lỗi mất ngữ cảnh.",
                excerpt: "Giảm 49% lỗi mất ngữ cảnh.",
                authorType: "ai_generated",
              },
              {
                statementId: "S2",
                text: "Ý bị Owner bỏ.",
                excerpt: "Ý bị Owner bỏ.",
                authorType: "ai_generated",
              },
            ],
          },
          {
            newsItemId: itemB.id,
            statements: [
              {
                statementId: "S3",
                text: "Fold điểm chunk về Lesson cha.",
                excerpt: "Fold điểm chunk về Lesson cha.",
                authorType: "ai_generated",
              },
            ],
          },
        ],
        draft: {
          sections: [
            {
              placement: "existing_h2",
              heading: "Kiến trúc",
              blocks: [
                {
                  subheading: "Contextual & Folding",
                  text: "Gộp từ hai nguồn.",
                  statementIds: ["S1", "S3"],
                },
              ],
            },
          ],
        },
        draftMeta: {
          traceId: "trace-abc",
          totalBlocks: 4,
          editedBlocks: 1,
          removedBlocks: 1,
          restoredSkipped: 0,
        },
      })
    );

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.provenanceCount).toBe(2);
    expect(data.archivedCount).toBe(2);

    const updated = await prisma.roadmapItem.findUnique({ where: { id: targetLesson.id } });
    expect(updated?.content).toContain("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(updated?.content).toContain("<h3>Contextual &amp; Folding</h3><p>Gộp từ hai nguồn.");
    expect(updated?.content).toMatch(/Gộp từ hai nguồn\.(<span data-provenance-ref="[^"]+"><\/span>){2}<\/p><h2>Ví dụ<\/h2>/);

    const provs = await prisma.knowledgeProvenance.findMany({ where: { lessonId: targetLesson.id } });
    expect(provs).toHaveLength(2);
    expect(provs.map((p) => p.excerpt).sort()).toEqual([
      "Fold điểm chunk về Lesson cha.",
      "Giảm 49% lỗi mất ngữ cảnh.",
    ]);

    expect(langfuseMock.createDraftEditScore).toHaveBeenCalledWith("trace-abc", 0.5, {
      totalBlocks: 4,
      editedBlocks: 1,
      removedBlocks: 1,
      restoredSkipped: 0,
    });
  });

  it("returns 400 when draft references an unknown statementId", async () => {
    const { roadmap, itemA } = await seedTwoSavedItems();
    const res = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "create_lesson",
        roadmapSlug: roadmap.slug,
        title: "New Lesson",
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              {
                statementId: "S1",
                text: "Ý 1.",
                excerpt: "Ý 1.",
                authorType: "ai_generated",
              },
            ],
          },
        ],
        draft: {
          sections: [
            {
              placement: "new_h2",
              heading: "Mục mới",
              blocks: [{ text: "Nội dung", statementIds: ["S99"] }],
            },
          ],
        },
      })
    );

    expect(res.status).toBe(400);
  });

  it("persists contradicts relations via relatedLessons and renders structured blocks in draft", async () => {
    const { roadmap, relatedLesson, itemA } = await seedTwoSavedItems();
    const res = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "create_lesson",
        roadmapSlug: roadmap.slug,
        title: "Structured & Contradicting Lesson",
        relatedLessons: [{ lessonId: relatedLesson.id, type: "contradicts" }],
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              {
                statementId: "S1",
                text: "Chunk nhỏ 200 token tăng recall.",
                excerpt: "Giảm 49% lỗi mất ngữ cảnh.",
                authorType: "ai_generated",
              },
            ],
          },
        ],
        draft: {
          sections: [
            {
              placement: "new_h2",
              heading: "So sánh",
              blocks: [
                {
                  kind: "callout",
                  calloutTone: "warning",
                  text: "Khác với BM25 thuần.",
                  statementIds: ["S1"],
                },
              ],
            },
          ],
        },
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    const lesson = await prisma.roadmapItem.findUniqueOrThrow({ where: { id: body.lesson.id } });
    expect(lesson.content).toContain('<blockquote data-callout-type="warning">');

    const relations = await prisma.knowledgeRelation.findMany();
    expect(relations).toHaveLength(1);
    expect(relations[0].relationType).toBe("contradicts");
  });

  it("replaces target H2 via placement=replace_h2 while preserving sibling markers and historical KnowledgeProvenance rows", async () => {
    const { roadmap, itemA, itemB } = await seedTwoSavedItems();
    const targetLesson = await prisma.roadmapItem.create({
      data: {
        roadmapId: roadmap.id,
        slug: "replace-h2-target",
        title: "Replace H2 Target",
        status: "target",
        content:
          '<h2>Tổng quan</h2><p>Mở đầu.</p><h2>Kiến trúc</h2><p>Bản cũ.</p><h2>Ví dụ</h2><p>Giữ nguyên.<span data-provenance-ref="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"></span></p>',
      },
    });

    const firstRes = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "append_to_lesson",
        lessonId: targetLesson.id,
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              {
                statementId: "S1",
                text: "Ý cũ nằm trong Kiến trúc.",
                excerpt: "Ý cũ nằm trong Kiến trúc.",
                authorType: "ai_generated",
              },
            ],
          },
        ],
        draft: {
          sections: [
            {
              placement: "existing_h2",
              heading: "Kiến trúc",
              blocks: [{ text: "Chèn cũ.", statementIds: ["S1"] }],
            },
          ],
        },
      })
    );
    expect(firstRes.status).toBe(201);

    const replaceRes = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "append_to_lesson",
        lessonId: targetLesson.id,
        sources: [
          {
            newsItemId: itemB.id,
            statements: [
              {
                statementId: "S1",
                text: "Kiến trúc v2 sạch sẽ.",
                excerpt: "Kiến trúc v2 sạch sẽ.",
                authorType: "ai_generated",
              },
            ],
          },
        ],
        draft: {
          sections: [
            {
              placement: "replace_h2",
              heading: "Kiến trúc",
              blocks: [{ text: "Kiến trúc v2 đã chưng cất.", statementIds: ["S1"] }],
            },
          ],
        },
      })
    );
    expect(replaceRes.status).toBe(201);

    const updated = await prisma.roadmapItem.findUniqueOrThrow({ where: { id: targetLesson.id } });
    expect(updated.content).not.toContain("Bản cũ.");
    expect(updated.content).not.toContain("Chèn cũ.");
    expect(updated.content).toContain("<h2>Kiến trúc</h2><p>Kiến trúc v2 đã chưng cất.");
    expect(updated.content).toContain("<h2>Ví dụ</h2><p>Giữ nguyên.<span data-provenance-ref=\"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb\"></span></p>");

    const provs = await prisma.knowledgeProvenance.findMany({ where: { lessonId: targetLesson.id } });
    expect(provs).toHaveLength(2);
  });

  it("allows distilling 1 NewsItem into 2 distinct Lessons across consecutive requests", async () => {
    const { roadmap, relatedLesson, itemA } = await seedTwoSavedItems();
    const secondLesson = await prisma.roadmapItem.create({
      data: {
        roadmapId: roadmap.id,
        slug: "second-target-lesson",
        title: "Second Target Lesson",
        status: "target",
        content: "<h2>Tổng quan</h2><p>Khung nền.</p>",
      },
    });

    const firstRes = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "append_to_lesson",
        lessonId: relatedLesson.id,
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              {
                statementId: "S1",
                text: "Góc nhìn bảo mật.",
                excerpt: "Góc nhìn bảo mật.",
                authorType: "ai_generated",
              },
            ],
          },
        ],
      })
    );
    expect(firstRes.status).toBe(201);

    const afterFirst = await prisma.newsItem.findUniqueOrThrow({ where: { id: itemA.id } });
    expect(afterFirst.archivedAt).not.toBeNull();

    const secondRes = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", {
        mode: "append_to_lesson",
        lessonId: secondLesson.id,
        sources: [
          {
            newsItemId: itemA.id,
            statements: [
              {
                statementId: "S1",
                text: "Góc nhìn hiệu năng.",
                excerpt: "Góc nhìn hiệu năng.",
                authorType: "ai_generated",
              },
            ],
          },
        ],
      })
    );
    expect(secondRes.status).toBe(201);

    const provsForItem = await prisma.knowledgeProvenance.findMany({ where: { newsItemId: itemA.id } });
    expect(provsForItem).toHaveLength(2);
    expect(new Set(provsForItem.map((p) => p.lessonId))).toEqual(
      new Set([relatedLesson.id, secondLesson.id])
    );
  });
});
