import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const prismaMock = vi.hoisted(() => ({
  roadmap: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
  roadmapSection: {
    findMany: vi.fn().mockResolvedValue([]),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  roadmapItem: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
}));

const ragReindexMock = vi.hoisted(() => ({
  notifyRoadmapChanged: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth/write-access", () => ({ requireWriteAccess: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/roadmap/rag-reindex", () => ragReindexMock);

import { DELETE, GET, PATCH, POST, PUT } from "@/app/api/v1/roadmaps/[slug]/sections/route";

describe("/api/v1/roadmaps/[slug]/sections", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.roadmapSection.findMany.mockResolvedValue([]);
  });

  const createReq = (url: string, method = "DELETE", body?: unknown) =>
    new NextRequest(url, {
      method,
      ...(body ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
    });
  const contextFor = (slug: string) => ({ params: Promise.resolve({ slug }) });

  describe("DELETE /api/v1/roadmaps/[slug]/sections", () => {
    it("returns 400 when section query param is missing or blank without calling prisma", async () => {
      const req1 = createReq("http://localhost/api/v1/roadmaps/my-topic/sections");
      const res1 = await DELETE(req1, contextFor("my-topic"));
      expect(res1.status).toBe(400);
      const body1 = await res1.json();
      expect(body1.error).toBe("section is required");
      expect(prismaMock.roadmap.findUnique).not.toHaveBeenCalled();

      const req2 = createReq("http://localhost/api/v1/roadmaps/my-topic/sections?section=%20");
      const res2 = await DELETE(req2, contextFor("my-topic"));
      expect(res2.status).toBe(400);
      expect(prismaMock.roadmap.findUnique).not.toHaveBeenCalled();
    });

    it("returns 404 when topic does not exist", async () => {
      prismaMock.roadmap.findUnique.mockResolvedValueOnce(null);
      prismaMock.roadmap.findMany.mockResolvedValueOnce([]);

      const req = createReq("http://localhost/api/v1/roadmaps/missing-topic/sections?section=Core");
      const res = await DELETE(req, contextFor("missing-topic"));

      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.error).toBe("Roadmap not found");
      expect(prismaMock.roadmapItem.updateMany).not.toHaveBeenCalled();
    });

    it("returns 404 when no lessons in the topic match the section", async () => {
      prismaMock.roadmap.findUnique.mockResolvedValueOnce({
        id: "rm-1",
        slug: "my-topic",
        title: "My Topic",
      });
      prismaMock.roadmapItem.findMany.mockResolvedValueOnce([
        { id: "item-1", section: "Other Section", roadmapId: "rm-1" },
        { id: "item-2", section: null, roadmapId: "rm-1" },
      ]);

      const req = createReq("http://localhost/api/v1/roadmaps/my-topic/sections?section=Core");
      const res = await DELETE(req, contextFor("my-topic"));

      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.error).toBe('No section "Core" in this topic');
      expect(prismaMock.roadmapItem.updateMany).not.toHaveBeenCalled();
    });

    it("matches case-insensitively with trimmed whitespace and updates only matching items to section: null", async () => {
      prismaMock.roadmap.findUnique.mockResolvedValueOnce({
        id: "rm-1",
        slug: "my-topic",
        title: "My Topic",
      });
      prismaMock.roadmapItem.findMany.mockResolvedValueOnce([
        { id: "item-1", section: "React Hooks", roadmapId: "rm-1" },
        { id: "item-2", section: "react   hooks", roadmapId: "rm-1" },
        { id: "item-3", section: "Other Section", roadmapId: "rm-1" },
        { id: "item-4", section: null, roadmapId: "rm-1" },
      ]);
      prismaMock.roadmapItem.updateMany.mockResolvedValueOnce({ count: 2 });

      const req = createReq("http://localhost/api/v1/roadmaps/my-topic/sections?section=%20react%20%20hooks%20");
      const res = await DELETE(req, contextFor("my-topic"));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ success: true, dissolved: 2 });

      expect(prismaMock.roadmapItem.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ["item-1", "item-2"] } },
        data: { section: null },
      });
      expect(prismaMock.roadmapItem.delete).not.toHaveBeenCalled();
      expect(prismaMock.roadmapItem.deleteMany).not.toHaveBeenCalled();
      expect(ragReindexMock.notifyRoadmapChanged).toHaveBeenCalledTimes(1);
    });
  });

  describe("PATCH /api/v1/roadmaps/[slug]/sections", () => {
    it("renames section when addressed by topic title", async () => {
      prismaMock.roadmap.findUnique.mockResolvedValueOnce(null);
      prismaMock.roadmap.findMany.mockResolvedValueOnce([
        { id: "rm-1", slug: "ai-architecture", title: "AI Architecture" },
      ]);
      prismaMock.roadmapItem.findMany.mockResolvedValueOnce([
        { id: "item-1", section: "Old Section", roadmapId: "rm-1" },
      ]);
      prismaMock.roadmapItem.updateMany.mockResolvedValueOnce({ count: 1 });

      const req = createReq("http://localhost/api/v1/roadmaps/AI%20Architecture/sections", "PATCH", {
        from: "Old Section",
        to: "New Section",
      });
      const res = await PATCH(req, contextFor("AI Architecture"));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ success: true, renamed: 1, section: "New Section" });
      expect(prismaMock.roadmapItem.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ["item-1"] } },
        data: { section: "New Section" },
      });
      expect(ragReindexMock.notifyRoadmapChanged).toHaveBeenCalledTimes(1);
    });
  });

  describe("POST & PUT & GET ordered RoadmapSection (ADR-0024)", () => {
    it("creates an empty chapter and reorders chapters by orderedSectionIds", async () => {
      prismaMock.roadmap.findUnique.mockResolvedValueOnce({
        id: "rm-1",
        slug: "ai-topic",
        title: "AI Topic",
      });
      prismaMock.roadmapSection.findMany.mockResolvedValueOnce([
        { id: "sec-1", roadmapId: "rm-1", title: "Foundations", description: null, order: 1 },
      ]);
      prismaMock.roadmapSection.create.mockResolvedValueOnce({
        id: "sec-2",
        roadmapId: "rm-1",
        title: "Advanced RAG",
        description: "Deep dive",
        order: 2,
      });

      const postRes = await POST(
        createReq("http://localhost/api/v1/roadmaps/ai-topic/sections", "POST", {
          title: "Advanced RAG",
          description: "Deep dive",
        }),
        contextFor("ai-topic")
      );
      expect(postRes.status).toBe(201);
      expect(await postRes.json()).toEqual({
        section: { id: "sec-2", title: "Advanced RAG", description: "Deep dive", order: 2 },
      });

      prismaMock.roadmap.findUnique.mockResolvedValueOnce({
        id: "rm-1",
        slug: "ai-topic",
        title: "AI Topic",
      });
      prismaMock.roadmapSection.findMany.mockResolvedValueOnce([
        { id: "sec-1", roadmapId: "rm-1", title: "Foundations", description: null, order: 1 },
        { id: "sec-2", roadmapId: "rm-1", title: "Advanced RAG", description: "Deep dive", order: 2 },
      ]);
      prismaMock.roadmapSection.update.mockResolvedValue({});

      const putRes = await PUT(
        createReq("http://localhost/api/v1/roadmaps/ai-topic/sections", "PUT", {
          orderedSectionIds: ["sec-2", "sec-1"],
        }),
        contextFor("ai-topic")
      );
      expect(putRes.status).toBe(200);
      expect(await putRes.json()).toEqual({ success: true, reordered: 2 });

      prismaMock.roadmap.findUnique.mockResolvedValueOnce({
        id: "rm-1",
        slug: "ai-topic",
        title: "AI Topic",
      });
      prismaMock.roadmapSection.findMany.mockResolvedValueOnce([
        { id: "sec-2", roadmapId: "rm-1", title: "Advanced RAG", description: "Deep dive", order: 1 },
        { id: "sec-1", roadmapId: "rm-1", title: "Foundations", description: null, order: 2 },
      ]);
      prismaMock.roadmapItem.findMany.mockResolvedValueOnce([{ section: "Foundations" }]);

      const getRes = await GET(
        createReq("http://localhost/api/v1/roadmaps/ai-topic/sections", "GET"),
        contextFor("ai-topic")
      );
      expect(getRes.status).toBe(200);
      expect((await getRes.json()).sections).toEqual(["Advanced RAG", "Foundations"]);
    });
  });
});
