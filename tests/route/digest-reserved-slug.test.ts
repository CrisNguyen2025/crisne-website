import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({
  hasWriteAccess: vi.fn(),
  requireWriteAccess: vi.fn(),
}));
vi.mock("@/lib/auth/write-access", () => writeAccess);

const ragReindex = vi.hoisted(() => ({
  notifyRoadmapChanged: vi.fn(),
  notifyOwnerMemoryChanged: vi.fn(),
}));
vi.mock("@/lib/roadmap/rag-reindex", () => ragReindex);

const langfuseMock = vi.hoisted(() => ({
  createDraftEditScore: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/ai/langfuse", () => langfuseMock);

import { prisma } from "@/lib/prisma";
import { POST as createTopic } from "@/app/api/v1/roadmaps/route";
import { PATCH as updateTopic } from "@/app/api/v1/roadmaps/[slug]/route";
import { POST as processBatchPost } from "@/app/api/news/process-batch/route";

const jsonReq = (url: string, method: "POST" | "PATCH", body: unknown) =>
  new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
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

describe("Reserved slug 'digest' across Topic create, update, and News import", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    writeAccess.hasWriteAccess.mockResolvedValue(true);
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await cleanAll();
  });

  afterAll(async () => {
    await cleanAll();
    await prisma.$disconnect();
  });

  it("allocates 'digest-topic' when creating a Topic titled 'Digest' and preserves slug on PATCH", async () => {
    const createRes = await createTopic(
      jsonReq("http://localhost/api/v1/roadmaps", "POST", { title: "Digest" })
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.roadmap.slug).toBe("digest-topic");

    // PATCH title or extra slug field must never mutate the Topic slug to 'digest'
    const patchRes = await updateTopic(
      jsonReq("http://localhost/api/v1/roadmaps/digest-topic", "PATCH", {
        title: "Digest Notes",
        slug: "digest",
      }),
      { params: Promise.resolve({ slug: "digest-topic" }) }
    );
    expect(patchRes.status).toBe(200);
    const patchedBody = await patchRes.json();
    expect(patchedBody.roadmap.slug).toBe("digest-topic");
    expect(patchedBody.roadmap.title).toBe("Digest Notes");
  });

  it("allocates 'digest-topic' when importing News into a new Topic titled 'Digest'", async () => {
    const newsItem = await prisma.newsItem.create({
      data: {
        sourceUrl: "https://example.com/digest-post",
        canonicalUrl: "https://example.com/digest-post",
        domain: "example.com",
        platform: "article",
        origin: "manual",
        title: "One-hand Digest Notes",
        tldr: "Tóm tắt ngắn.",
        takeaways: JSON.stringify(["Ghi nhớ ý chính."]),
        tags: JSON.stringify(["digest"]),
        ingestStatus: "ready",
        reviewStatus: "published",
        isSaved: true,
      },
    });

    const res = await processBatchPost(
      jsonReq("http://localhost/api/news/process-batch", "POST", {
        mode: "create_lesson",
        newTopicTitle: "Digest",
        title: "First Digest Lesson",
        sources: [
          {
            newsItemId: newsItem.id,
            statements: [
              {
                text: "Ôn nhẩm giúp nhớ lại trước khi xem đoạn gốc.",
                excerpt: "Ôn nhẩm giúp nhớ lại trước khi xem đoạn gốc.",
                authorType: "human",
              },
            ],
          },
        ],
      })
    );
    expect(res.status).toBe(201);

    const createdTopic = await prisma.roadmap.findUnique({
      where: { slug: "digest-topic" },
    });
    expect(createdTopic).not.toBeNull();
    expect(createdTopic?.title).toBe("Digest");
    expect(await prisma.roadmap.findUnique({ where: { slug: "digest" } })).toBeNull();
  });
});
