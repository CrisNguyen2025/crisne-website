import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const prismaMock = vi.hoisted(() => ({
  roadmapItem: {
    findFirst: vi.fn(),
    count: vi.fn(),
    findMany: vi.fn(),
  },
  slugRedirect: {
    findUnique: vi.fn(),
  },
  knowledgeRelation: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  newsItem: {
    count: vi.fn(),
  },
}));

const writeAccessMock = vi.hoisted(() => ({
  requireWriteAccess: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth/write-access", () => writeAccessMock);

import { GET as getLesson } from "@/app/api/v1/roadmaps/items/[id]/route";
import { GET as getSignals } from "@/app/api/v1/roadmaps/signals/route";

const sampleLesson = {
  id: "lesson-1",
  slug: "hybrid-rag",
  title: "Hybrid RAG",
  description: "BM25 + vector",
  section: "Retrieval",
  order: 2,
  content: "<h2>Overview</h2><p>Hybrid search details.</p>",
  status: "learning",
  statusUpdatedAt: new Date("2026-12-05T10:00:00Z"),
  reviewIntervalDays: 3,
  nextReviewAt: new Date("2026-12-08T10:00:00Z"),
  easeScore: 2.5,
  roadmap: { slug: "ai-architecture", title: "AI & LLM Architecture" },
  createdAt: new Date("2026-12-01T00:00:00Z"),
  updatedAt: new Date("2026-12-05T10:00:00Z"),
};

describe("GET /api/v1/roadmaps/items/[id] (ADR-0027)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeAccessMock.requireWriteAccess.mockResolvedValue(null);
    prismaMock.roadmapItem.findFirst.mockResolvedValue(null);
    prismaMock.slugRedirect.findUnique.mockResolvedValue(null);
  });

  it("returns 401 when caller lacks write access", async () => {
    writeAccessMock.requireWriteAccess.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })
    );
    const req = new NextRequest(
      "http://localhost/api/v1/roadmaps/items/hybrid-rag"
    );
    const res = await getLesson(req, {
      params: Promise.resolve({ id: "hybrid-rag" }),
    });
    expect(res.status).toBe(401);
  });

  it("resolves a lesson directly by id or slug with Owner fields", async () => {
    prismaMock.roadmapItem.findFirst.mockResolvedValueOnce(sampleLesson);
    const req = new NextRequest(
      "http://localhost/api/v1/roadmaps/items/hybrid-rag"
    );
    const res = await getLesson(req, {
      params: Promise.resolve({ id: "hybrid-rag" }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.item).toMatchObject({
      id: "lesson-1",
      slug: "hybrid-rag",
      title: "Hybrid RAG",
      status: "learning",
      roadmapSlug: "ai-architecture",
      reviewIntervalDays: 3,
    });
  });

  it("falls back to SlugRedirect when old lesson slug is requested", async () => {
    prismaMock.roadmapItem.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(sampleLesson);
    prismaMock.slugRedirect.findUnique.mockResolvedValueOnce({
      fromSlug: "old-hybrid-rag",
      entity: "lesson",
      targetId: "lesson-1",
    });

    const req = new NextRequest(
      "http://localhost/api/v1/roadmaps/items/old-hybrid-rag"
    );
    const res = await getLesson(req, {
      params: Promise.resolve({ id: "old-hybrid-rag" }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.item.id).toBe("lesson-1");
  });

  it("returns 404 when neither lesson nor redirect exists", async () => {
    const req = new NextRequest(
      "http://localhost/api/v1/roadmaps/items/missing-slug"
    );
    const res = await getLesson(req, {
      params: Promise.resolve({ id: "missing-slug" }),
    });
    expect(res.status).toBe(404);
  });
});

describe("GET /api/v1/roadmaps/signals (ADR-0027)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeAccessMock.requireWriteAccess.mockResolvedValue(null);
    prismaMock.knowledgeRelation.findMany.mockResolvedValue([]);
    prismaMock.knowledgeRelation.count.mockResolvedValue(0);
    prismaMock.roadmapItem.count.mockResolvedValue(0);
    prismaMock.roadmapItem.findMany.mockResolvedValue([]);
    prismaMock.newsItem.count.mockResolvedValue(0);
  });

  it("returns 401 when caller lacks write access", async () => {
    writeAccessMock.requireWriteAccess.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })
    );
    const res = await getSignals(
      new NextRequest("http://localhost/api/v1/roadmaps/signals")
    );
    expect(res.status).toBe(401);
  });

  it("rejects out-of-range limit with 400", async () => {
    const res = await getSignals(
      new NextRequest("http://localhost/api/v1/roadmaps/signals?limit=999")
    );
    expect(res.status).toBe(400);
  });

  it("returns contradicts, deduplicated prerequisiteIds, pendingNewsCount, stagedNewsCount, dueReviewCount, dueReviewLessons, and staleLearningCount", async () => {
    prismaMock.knowledgeRelation.findMany
      .mockResolvedValueOnce([
        {
          status: "pending_review",
          note: "Breaking API in v2",
          fromLesson: {
            id: "l1",
            slug: "sdk-v1",
            title: "SDK v1",
            section: "Core",
            roadmap: { slug: "ai", title: "AI" },
          },
          toLesson: {
            id: "l2",
            slug: "sdk-v2",
            title: "SDK v2",
            section: "Core",
            roadmap: { slug: "ai", title: "AI" },
          },
        },
      ])
      .mockResolvedValueOnce([
        { fromLessonId: "p1" },
        { fromLessonId: "p1" },
        { fromLessonId: "p2" },
      ]);
    prismaMock.knowledgeRelation.count.mockResolvedValueOnce(1);
    prismaMock.roadmapItem.count
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(1);
    prismaMock.roadmapItem.findMany.mockResolvedValueOnce([
      {
        id: "due-1",
        slug: "hybrid-rag",
        title: "Hybrid RAG",
        nextReviewAt: new Date("2026-12-12T00:00:00Z"),
        roadmap: { slug: "ai", title: "AI" },
      },
    ]);
    prismaMock.newsItem.count
      .mockResolvedValueOnce(7)
      .mockResolvedValueOnce(2);

    const res = await getSignals(
      new NextRequest(
        "http://localhost/api/v1/roadmaps/signals?topicSlug=ai&limit=10"
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      contradicts: [
        {
          lessonId: "l1",
          lessonSlug: "sdk-v1",
          title: "SDK v1",
          roadmapSlug: "ai",
          roadmapTitle: "AI",
          relatedLessonId: "l2",
          relatedLessonSlug: "sdk-v2",
          relatedTitle: "SDK v2",
          status: "pending_review",
          note: "Breaking API in v2",
        },
      ],
      contradictsCount: 1,
      prerequisiteIds: ["p1", "p2"],
      pendingNewsCount: 7,
      stagedNewsCount: 2,
      dueReviewCount: 3,
      dueReviewLessons: [
        {
          id: "due-1",
          slug: "hybrid-rag",
          title: "Hybrid RAG",
          roadmapSlug: "ai",
          roadmapTitle: "AI",
          nextReviewAt: "2026-12-12T00:00:00.000Z",
        },
      ],
      staleLearningCount: 1,
    });
      expect(prismaMock.newsItem.count).toHaveBeenNthCalledWith(1, {
      where: {
        reviewStatus: { not: "dismissed" },
        isSaved: true,
        archivedAt: null,
        ingestStatus: "ready",
      },
    });
  });

  it("includes prerequisiteEdges only when includeEdges=true (CB-2)", async () => {
    prismaMock.knowledgeRelation.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ fromLessonId: "l-pre" }])
      .mockResolvedValueOnce([
        {
          toLessonId: "l-dep",
          fromLesson: {
            id: "l-pre",
            slug: "vector-basics",
            title: "Vector Basics",
            status: "target",
            roadmap: { slug: "ai" },
          },
        },
      ]);

    const res = await getSignals(
      new NextRequest(
        "http://localhost/api/v1/roadmaps/signals?includeEdges=true"
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.prerequisiteEdges).toEqual([
      {
        prerequisiteLessonId: "l-pre",
        prerequisiteSlug: "vector-basics",
        prerequisiteTitle: "Vector Basics",
        prerequisiteRoadmapSlug: "ai",
        prerequisiteStatus: "target",
        dependentLessonId: "l-dep",
      },
    ]);
  });
});
