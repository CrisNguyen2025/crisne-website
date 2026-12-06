import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
const r2Mocks = vi.hoisted(() => ({
  getNewsRawText: vi.fn(),
  copyNewsSnapshotForProvenance: vi.fn(),
}));

vi.mock("@/lib/auth/write-access", () => writeAccess);
vi.mock("@/lib/r2-private", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/r2-private")>();
  return {
    ...actual,
    getNewsRawText: r2Mocks.getNewsRawText,
    copyNewsSnapshotForProvenance: r2Mocks.copyNewsSnapshotForProvenance,
  };
});

import { prisma } from "@/lib/prisma";
import { GET as provenanceGet } from "@/app/api/v1/roadmaps/items/[id]/provenance/route";
import {
  GET as relationsGet,
  PATCH as relationsPatch,
  POST as relationsPost,
} from "@/app/api/v1/roadmaps/items/[id]/relations/route";
import { GET as snapshotGet } from "@/app/api/v1/roadmaps/provenance/[id]/snapshot/route";
import { buildStatementsHtml, createClaimRefKey } from "@/lib/provenance/markers";

const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });

const jsonReq = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

async function cleanDb() {
  await prisma.knowledgeRelation.deleteMany();
  await prisma.knowledgeProvenance.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
}

describe("Phase 4 provenance snapshot route & contradicts review lifecycle", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await cleanDb();
  });

  afterAll(async () => {
    await cleanDb();
    await prisma.$disconnect();
  });

  it("enforces Owner write access on snapshot GET and relations PATCH", async () => {
    writeAccess.requireWriteAccess.mockResolvedValue(
      new Response("Unauthorized", { status: 401 })
    );

    const [snapRes, patchRes] = await Promise.all([
      snapshotGet(
        jsonReq("http://localhost/api/v1/roadmaps/provenance/k1/snapshot", "GET"),
        idCtx("k1")
      ),
      relationsPatch(
        jsonReq("http://localhost/api/v1/roadmaps/items/l1/relations", "PATCH", {
          targetLessonId: "l2",
          status: "accepted",
        }),
        idCtx("l1")
      ),
    ]);

    expect([snapRes.status, patchRes.status]).toEqual([401, 401]);
  });

  it("exposes hasSnapshot on provenance DTO and serves immutable R2 text by claimRefKey", async () => {
    const topic = await prisma.roadmap.create({
      data: { slug: "rag-topic", title: "RAG Systems" },
    });
    const claimKey = createClaimRefKey();
    const lesson = await prisma.roadmapItem.create({
      data: {
        roadmapId: topic.id,
        slug: "chunking",
        title: "Chunking",
        content: buildStatementsHtml([{ text: "Semantic chunking giữ ngữ cảnh.", claimRefKey: claimKey }]),
      },
    });
    await prisma.knowledgeProvenance.create({
      data: {
        lessonId: lesson.id,
        claimRefKey: claimKey,
        sourceName: "anthropic.com",
        sourceUrl: "https://www.anthropic.com/news/contextual-retrieval",
        sourceTitle: "Contextual Retrieval",
        excerpt: "Contextual embeddings reduce retrieval failure",
        authorType: "ai_generated",
        collectedAt: new Date("2026-12-01T00:00:00Z"),
        snapshotR2Key: "provenance-raw/news-123.txt",
      },
    });

    const provRes = await provenanceGet(
      jsonReq(`http://localhost/api/v1/roadmaps/items/${lesson.id}/provenance`, "GET"),
      idCtx(lesson.id)
    );
    expect(provRes.status).toBe(200);
    const provBody = await provRes.json();
    expect(provBody.provenances[0].hasSnapshot).toBe(true);

    r2Mocks.getNewsRawText.mockResolvedValueOnce("Full immutable snapshot text from R2.");
    const snapRes = await snapshotGet(
      jsonReq(`http://localhost/api/v1/roadmaps/provenance/${claimKey}/snapshot`, "GET"),
      idCtx(claimKey)
    );
    expect(snapRes.status).toBe(200);
    const snapBody = await snapRes.json();
    expect(snapBody).toMatchObject({
      claimRefKey: claimKey,
      sourceName: "anthropic.com",
      rawText: "Full immutable snapshot text from R2.",
    });
  });

  it("tracks contradicts relations from pending_review -> accepted -> dismissed", async () => {
    const topic = await prisma.roadmap.create({
      data: { slug: "next-topic", title: "Next.js" },
    });
    const oldLesson = await prisma.roadmapItem.create({
      data: { roadmapId: topic.id, slug: "getserversideprops", title: "Pages SSR" },
    });
    const newLesson = await prisma.roadmapItem.create({
      data: { roadmapId: topic.id, slug: "server-components", title: "App Router RSC" },
    });

    const createRes = await relationsPost(
      jsonReq(`http://localhost/api/v1/roadmaps/items/${oldLesson.id}/relations`, "POST", {
        targetLessonId: newLesson.id,
        relationType: "contradicts",
        note: "App Router thay thế getServerSideProps",
      }),
      idCtx(oldLesson.id)
    );
    expect(createRes.status).toBe(201);

    const pendingBody = await (
      await relationsGet(
        jsonReq(`http://localhost/api/v1/roadmaps/items/${oldLesson.id}/relations`, "GET"),
        idCtx(oldLesson.id)
      )
    ).json();
    expect(pendingBody.relations[0]).toMatchObject({
      lessonId: newLesson.id,
      relationType: "contradicts",
      status: "pending_review",
      note: "App Router thay thế getServerSideProps",
    });

    const acceptRes = await relationsPatch(
      jsonReq(`http://localhost/api/v1/roadmaps/items/${oldLesson.id}/relations`, "PATCH", {
        targetLessonId: newLesson.id,
        relationType: "contradicts",
        status: "accepted",
      }),
      idCtx(oldLesson.id)
    );
    expect(acceptRes.status).toBe(200);

    const dismissRes = await relationsPatch(
      jsonReq(`http://localhost/api/v1/roadmaps/items/${oldLesson.id}/relations`, "PATCH", {
        targetLessonId: newLesson.id,
        relationType: "contradicts",
        status: "dismissed",
      }),
      idCtx(oldLesson.id)
    );
    expect(dismissRes.status).toBe(200);

    const afterDismiss = await (
      await relationsGet(
        jsonReq(`http://localhost/api/v1/roadmaps/items/${oldLesson.id}/relations`, "GET"),
        idCtx(oldLesson.id)
      )
    ).json();
    expect(afterDismiss.relations).toEqual([]);
  });
});
