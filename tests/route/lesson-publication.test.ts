// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import dns from "node:dns";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { enqueueNewsUrl } from "@/lib/news/ingest";
import { loadPublicLesson, stripProvenanceMarkers } from "@/lib/publication/lesson-adapter";
import { POST as askAbotPost } from "@/app/api/news/[id]/ask-abot/route";
import { GET as provenanceGet } from "@/app/api/v1/roadmaps/items/[id]/provenance/route";
import {
  DELETE as lessonPublicationDelete,
  POST as lessonPublicationPost,
} from "@/app/api/v1/roadmaps/items/[id]/publication/route";
import {
  GET as relationsGet,
  POST as relationsPost,
} from "@/app/api/v1/roadmaps/items/[id]/relations/route";

const jsonRequest = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    ...(body !== undefined
      ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }
      : {}),
  });

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

async function cleanTables() {
  await prisma.publication.deleteMany();
  await prisma.knowledgeProvenance.deleteMany();
  await prisma.knowledgeRelation.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
  await prisma.ingestJob.deleteMany();
  await prisma.newsItem.deleteMany();
}

describe("Batch 6: Lesson publication, contradicts relation, canonicalEntityKey & Ask Abot", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    vi.spyOn(dns.promises, "lookup").mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
    ] as never);
    await cleanTables();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await cleanTables();
    await prisma.$disconnect();
  });

  it("publishes a Lesson cleanly, strips provenance markers, exposes publicationToken, and revokes on DELETE", async () => {
    const roadmap = await prisma.roadmap.create({
      data: { slug: "ai-systems", title: "AI Systems" },
    });
    const lesson = await prisma.roadmapItem.create({
      data: {
        roadmapId: roadmap.id,
        slug: "prompt-caching",
        title: "Prompt Caching",
        section: "Optimization",
        description: "Giảm chi phí system prompt.",
        content:
          '<p>Cache TTL giúp giảm 90% chi phí.<span data-provenance-ref="550e8400-e29b-41d4-a716-446655440000"></span></p>',
      },
    });
    await prisma.knowledgeProvenance.create({
      data: {
        lessonId: lesson.id,
        claimRefKey: "550e8400-e29b-41d4-a716-446655440000",
        sourceName: "Anthropic",
        sourceUrl: "https://anthropic.com/news/prompt-caching",
        sourceTitle: "Prompt Caching Release",
        excerpt: "Excerpt note",
        authorType: "ai_assisted",
        collectedAt: new Date(),
      },
    });

    writeAccess.requireWriteAccess.mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const unauth = await lessonPublicationPost(
      jsonRequest(`http://localhost/api/v1/roadmaps/items/${lesson.id}/publication`, "POST"),
      idContext(lesson.id)
    );
    expect(unauth.status).toBe(401);

    writeAccess.requireWriteAccess.mockResolvedValue(null);
    const pubRes = await lessonPublicationPost(
      jsonRequest(`http://localhost/api/v1/roadmaps/items/${lesson.id}/publication`, "POST"),
      idContext(lesson.id)
    );
    expect(pubRes.status).toBe(200);
    const pubData = await pubRes.json();
    expect(pubData.path).toBe(`/p/${pubData.token}`);

    const publicLesson = await loadPublicLesson(lesson.id);
    expect(publicLesson?.html).not.toContain("data-provenance-ref");
    expect(publicLesson?.markdown).toContain("# Prompt Caching");
    expect(publicLesson?.sources).toEqual([
      {
        sourceName: "Anthropic",
        sourceTitle: "Prompt Caching Release",
        url: "https://anthropic.com/news/prompt-caching",
      },
    ]);
    expect(stripProvenanceMarkers('<p>Text<span data-provenance-ref="abc"></span></p>')).toBe(
      "<p>Text</p>"
    );

    const provRes = await provenanceGet(
      jsonRequest(`http://localhost/api/v1/roadmaps/items/${lesson.id}/provenance`, "GET"),
      idContext(lesson.id)
    );
    expect(provRes.status).toBe(200);
    const provJson = await provRes.json();
    expect(provJson.publicationToken).toBe(pubData.token);

    const delRes = await lessonPublicationDelete(
      jsonRequest(`http://localhost/api/v1/roadmaps/items/${lesson.id}/publication`, "DELETE"),
      idContext(lesson.id)
    );
    expect(delRes.status).toBe(204);
  });

  it("supports contradicts relationType on Lesson relations", async () => {
    const roadmap = await prisma.roadmap.create({ data: { slug: "rel-topic", title: "Rel" } });
    const l1 = await prisma.roadmapItem.create({
      data: { roadmapId: roadmap.id, slug: "lesson-a", title: "Lesson A" },
    });
    const l2 = await prisma.roadmapItem.create({
      data: { roadmapId: roadmap.id, slug: "lesson-b", title: "Lesson B" },
    });

    const postRes = await relationsPost(
      jsonRequest(`http://localhost/api/v1/roadmaps/items/${l1.id}/relations`, "POST", {
        targetLessonId: l2.id,
        relationType: "contradicts",
      }),
      idContext(l1.id)
    );
    expect(postRes.status).toBe(201);

    const getRes = await relationsGet(
      jsonRequest(`http://localhost/api/v1/roadmaps/items/${l1.id}/relations`, "GET"),
      idContext(l1.id)
    );
    const body = await getRes.json();
    expect(body.relations).toEqual([
      expect.objectContaining({
        lessonId: l2.id,
        relationType: "contradicts",
      }),
    ]);
  });

  it("deduplicates cross-source URLs sharing canonicalEntityKey (e.g. arXiv abs vs pdf)", async () => {
    const first = await enqueueNewsUrl(
      { url: "https://arxiv.org/abs/2611.99999v1", origin: "manual" },
      { allowAnyPublicDomain: true, skipWake: true }
    );
    if (first.status !== "queued") throw new Error(`Expected queued, got ${first.status}`);

    const second = await enqueueNewsUrl(
      { url: "https://arxiv.org/pdf/2611.99999.pdf", origin: "cron" },
      { allowAnyPublicDomain: true, skipWake: true }
    );
    if (second.status !== "duplicate") throw new Error(`Expected duplicate, got ${second.status}`);
    expect(second.item.id).toBe(first.item.id);
  });

  it("proxies POST /api/news/[id]/ask-abot to RAG service with auth & 503 fallback", async () => {
    const item = await prisma.newsItem.create({
      data: {
        sourceUrl: "https://example.org/news-qa",
        canonicalUrl: "https://example.org/news-qa",
        domain: "example.org",
        platform: "article",
        origin: "manual",
        title: "Test News QA",
        tldr: "TLDR body",
        takeaways: JSON.stringify(["Point one"]),
        ingestStatus: "ready",
      },
    });

    const unconfigured = await askAbotPost(
      jsonRequest(`http://localhost/api/news/${item.id}/ask-abot`, "POST", {
        question: "Liên quan gì?",
      }),
      idContext(item.id)
    );
    expect(unconfigured.status).toBe(503);

    vi.stubEnv("RAG_SERVICE_URL", "http://127.0.0.1:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "test-internal-secret");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            answer: "Liên quan trực tiếp tới bài RAG Caching.",
            related_lessons: [
              {
                lesson_id: "l1",
                lesson_slug: "rag-caching",
                topic_slug: "ai",
                topic_title: "AI",
                title: "RAG Caching",
                section: "Perf",
              },
            ],
            trace_id: "trace-qa-1",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    const okRes = await askAbotPost(
      jsonRequest(`http://localhost/api/news/${item.id}/ask-abot`, "POST", {
        question: "Tin này liên quan gì tới roadmap của tôi?",
      }),
      idContext(item.id)
    );
    expect(okRes.status).toBe(200);
    const data = await okRes.json();
    expect(data.answer).toContain("RAG Caching");
    expect(data.relatedLessons).toHaveLength(1);
    expect(data.traceId).toBe("trace-qa-1");
  });
});
