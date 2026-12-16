import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));

const redirectMock = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`REDIRECT ${path}`);
  })
);
vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@/components/ui/page-view-transition", () => ({
  PageViewTransition: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("@/components/digest/DigestWorkspace", () => ({
  DigestWorkspace: () => null,
}));

import { prisma } from "@/lib/prisma";
import DigestPage from "@/app/digest/page";
import {
  loadDigestOverviewAction,
  reconcileDigestSessionAction,
} from "@/app/digest/actions";
import {
  loadDigestOverview,
  reconcileDigestLessons,
} from "@/lib/roadmap/digest-queries";
import { DIGEST_MAX_EXCLUDE_IDS } from "@/lib/roadmap/digest-types";

async function cleanAll() {
  await prisma.knowledgeRelation.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
}

describe("/digest page auth, actions, and bounded queries", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv("AUTH_OWNER_EMAILS", "owner@crisne.blog");
    vi.stubEnv("DEV_OWNER_BYPASS", "false");
    authMock.mockResolvedValue({ user: { email: "owner@crisne.blog" } });
    await cleanAll();
  });

  afterAll(async () => {
    await cleanAll();
    await prisma.$disconnect();
  });

  it("blocks Visitors from DigestPage and Server Actions without querying Prisma", async () => {
    const roadmapSpy = vi.spyOn(prisma.roadmap, "findMany");
    const itemCountSpy = vi.spyOn(prisma.roadmapItem, "count");
    const itemFindManySpy = vi.spyOn(prisma.roadmapItem, "findMany");

    // Signed out
    authMock.mockResolvedValueOnce(null);
    await expect(
      DigestPage({ searchParams: Promise.resolve({ topic: "ai" }) })
    ).rejects.toThrow("REDIRECT /login?callbackUrl=%2Fdigest%3Ftopic%3Dai");

    // Non-owner email
    authMock.mockResolvedValueOnce({ user: { email: "visitor@example.com" } });
    await expect(
      DigestPage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow("REDIRECT /login?callbackUrl=%2Fdigest");

    authMock.mockResolvedValueOnce({ user: { email: "visitor@example.com" } });
    expect(await loadDigestOverviewAction({})).toEqual({
      ok: false,
      unauthorized: true,
    });

    authMock.mockResolvedValueOnce({ user: { email: "visitor@example.com" } });
    expect(await reconcileDigestSessionAction({ ids: ["l1"] })).toEqual({
      ok: false,
      unauthorized: true,
    });

    expect(roadmapSpy).not.toHaveBeenCalled();
    expect(itemCountSpy).not.toHaveBeenCalled();
    expect(itemFindManySpy).not.toHaveBeenCalled();
  });

  it("renders DigestPage for Owner, handles DB errors safely, and refuses invalid topic fallback", async () => {
    await prisma.roadmap.create({
      data: { slug: "ai", title: "AI Engineering", order: 1 },
    });

    const invalidPage = (await DigestPage({
      searchParams: Promise.resolve({ topic: "unknown-topic" }),
    })) as unknown as {
      props: {
        children: {
          props: {
            initialOverview: { kind: string; requestedTopicSlug?: string };
            initialError: string | null;
          };
        };
      };
    };
    const workspaceProps = invalidPage.props.children.props;
    expect(workspaceProps.initialError).toBeNull();
    expect(workspaceProps.initialOverview).toMatchObject({
      kind: "invalid_topic",
      requestedTopicSlug: "unknown-topic",
    });

    vi.spyOn(prisma.roadmap, "findMany").mockRejectedValueOnce(
      new Error("DB offline")
    );
    const errorPage = (await DigestPage({
      searchParams: Promise.resolve({}),
    })) as unknown as {
      props: {
        children: {
          props: {
            initialOverview: unknown;
            initialError: string | null;
          };
        };
      };
    };
    expect(errorPage.props.children.props.initialOverview).toBeNull();
    expect(errorPage.props.children.props.initialError).toBe(
      "Không thể tải danh sách ôn tập."
    );
  });

  it("pages past 24 items without losing eligible lessons behind code-only entries", async () => {
    const topic = await prisma.roadmap.create({
      data: { slug: "many", title: "Many", order: 1 },
    });
    const rows = Array.from({ length: 50 }, (_, i) => ({
      id: String(i).padStart(3, "0"),
      slug: `lesson-${i}`,
      title: `Lesson ${i}`,
      roadmapId: topic.id,
      status: "known",
      content:
        i < 24
          ? "<pre><code>x()</code></pre>"
          : "<p>Đây là một đoạn văn đủ dài để ôn lại nội dung của bài học.</p>",
    }));
    await prisma.roadmapItem.createMany({ data: rows });
    const excludeIds: string[] = [];
    const eligible: string[] = [];
    for (const expectedSize of [24, 24, 2]) {
      const result = await loadDigestOverviewAction({
        topicSlug: "many",
        excludeIds,
      });
      if (!result.ok || result.overview.kind !== "ready")
        throw new Error("Expected overview");
      const { reviewItems, hasMoreCandidates, reviewableTotal } =
        result.overview;
      expect(reviewableTotal).toBe(50);
      expect(reviewItems).toHaveLength(expectedSize);
      excludeIds.push(...reviewItems.map((item) => item.id));
      eligible.push(
        ...reviewItems.filter((item) => item.prompt).map((item) => item.id)
      );
      expect(hasMoreCandidates).toBe(excludeIds.length < rows.length);
    }
    expect(eligible).toEqual(rows.slice(24).map((row) => row.id));
  });

  it("rejects oversized excludeIds at action boundary and deduplicates excludeIds in queries", async () => {
    const roadmapSpy = vi.spyOn(prisma.roadmap, "findMany");
    const oversized = Array.from(
      { length: DIGEST_MAX_EXCLUDE_IDS + 1 },
      (_, i) => `id-${i}`
    );
    const rejected = await loadDigestOverviewAction({ excludeIds: oversized });
    expect(rejected).toMatchObject({ ok: false, unauthorized: false });
    expect(roadmapSpy).not.toHaveBeenCalled();

    const topic = await prisma.roadmap.create({
      data: { slug: "dedup", title: "Dedup", order: 1 },
    });
    await prisma.roadmapItem.createMany({
      data: [
        {
          id: "k1",
          roadmapId: topic.id,
          slug: "k1",
          title: "First",
          status: "known",
          content: "<p>Đoạn văn thứ nhất đủ dài để hiện trên bảng ôn tập.</p>",
        },
        {
          id: "k2",
          roadmapId: topic.id,
          slug: "k2",
          title: "Second",
          status: "known",
          content: "<p>Đoạn văn thứ hai đủ dài để hiện trên bảng ôn tập.</p>",
        },
      ],
    });

    const filtered = await loadDigestOverview({
      topicSlug: "dedup",
      excludeIds: ["k1", "k1", "  k1  "],
    });
    expect(filtered.kind).toBe("ready");
    if (filtered.kind === "ready") {
      expect(filtered.reviewItems.map((item) => item.id)).toEqual(["k2"]);
    }
  });

  it("skips empty content stubs in paginated reviewItems while keeping full reviewableTotal", async () => {
    const topic = await prisma.roadmap.create({
      data: { slug: "stubs", title: "Stubs", order: 1 },
    });
    await prisma.roadmapItem.createMany({
      data: [
        {
          id: "stub-null",
          roadmapId: topic.id,
          slug: "stub-null",
          title: "Stub Null",
          status: "known",
          content: null,
        },
        {
          id: "stub-empty",
          roadmapId: topic.id,
          slug: "stub-empty",
          title: "Stub Empty",
          status: "known",
          content: "",
        },
        {
          id: "real-1",
          roadmapId: topic.id,
          slug: "real-1",
          title: "Real Lesson",
          status: "known",
          content: "<p>Nội dung đầy đủ để tạo thẻ ôn nhẩm cho người học.</p>",
        },
      ],
    });

    const ov = await loadDigestOverview({ topicSlug: "stubs" });
    expect(ov.kind).toBe("ready");
    if (ov.kind === "ready") {
      expect(ov.unscheduledCount).toBe(3);
      expect(ov.reviewableTotal).toBe(3);
      expect(ov.reviewItems.map((item) => item.id)).toEqual(["real-1"]);
      expect(ov.hasMoreCandidates).toBe(false);
    }
  });

  it("loads due + unscheduled counts, stable order, learning/target fallback, and strips raw HTML with zero writes", async () => {
    const now = new Date("2026-12-16T10:00:00Z");
    const updateSpy = vi.spyOn(prisma.roadmapItem, "update");
    const createSpy = vi.spyOn(prisma.roadmapItem, "create");
    const deleteSpy = vi.spyOn(prisma.roadmapItem, "delete");

    const ai = await prisma.roadmap.create({
      data: { slug: "ai", title: "AI Engineering", order: 1 },
    });
    const be = await prisma.roadmap.create({
      data: { slug: "backend", title: "Backend", order: 2 },
    });

    // 2 due (overdue + exact now), 4 unscheduled (1 null, 2 dated, 1 code-only), 1 future
    await prisma.roadmapItem.createMany({
      data: [
        {
          id: "k-due-1",
          roadmapId: ai.id,
          slug: "vector-embeddings",
          title: "Vector Embeddings",
          status: "known",
          nextReviewAt: new Date("2026-12-14T10:00:00Z"),
          content:
            "<h2>Cosine similarity</h2><p>Cosine similarity đo góc giữa hai vector embedding trong không gian chiều cao.</p>",
        },
        {
          id: "k-due-2",
          roadmapId: be.id,
          slug: "hybrid-search",
          title: "Hybrid Search",
          status: "known",
          nextReviewAt: new Date("2026-12-16T10:00:00Z"), // exact now
          content:
            "<p>Hybrid search kết hợp BM25 và vector search để cân bằng từ khoá và ngữ nghĩa.</p>",
        },
        {
          id: "k-unsched-null",
          roadmapId: ai.id,
          slug: "reranking",
          title: "Reranking",
          status: "known",
          nextReviewAt: null,
          statusUpdatedAt: null,
          content:
            "<h2>Cross-encoder</h2><p>Cross-encoder chấm điểm từng cặp query và passage chính xác hơn bi-encoder.</p>",
        },
        {
          id: "k-unsched-code-only",
          roadmapId: ai.id,
          slug: "code-only",
          title: "Code Only",
          status: "known",
          nextReviewAt: null,
          statusUpdatedAt: new Date("2026-12-01T00:00:00Z"),
          content: "<pre><code>const x = 1;</code></pre>",
        },
        {
          id: "k-unsched-old",
          roadmapId: be.id,
          slug: "connection-pool",
          title: "Connection Pool",
          status: "known",
          nextReviewAt: null,
          statusUpdatedAt: new Date("2026-12-02T00:00:00Z"),
          content:
            "<h2>Pool sizing</h2><p>Giới hạn số kết nối giúp database tránh nghẽn context switching và cạn RAM.</p>",
        },
        {
          id: "k-unsched-newer",
          roadmapId: be.id,
          slug: "index-tuning",
          title: "Index Tuning",
          status: "known",
          nextReviewAt: null,
          statusUpdatedAt: new Date("2026-12-05T00:00:00Z"),
          content:
            "<h2>Composite index</h2><p>Thứ tự cột trong composite index quyết định khả năng lọc theo prefix.</p>",
        },
        {
          id: "k-future",
          roadmapId: ai.id,
          slug: "future-topic",
          title: "Future Lesson",
          status: "known",
          nextReviewAt: new Date("2026-12-16T10:05:00Z"),
          content:
            "<p>Bài này hẹn trong tương lai nên chưa nằm trong danh sách đến hạn.</p>",
        },
        {
          id: "l-stale",
          roadmapId: ai.id,
          slug: "tracing",
          title: "Tracing",
          status: "learning",
          statusUpdatedAt: new Date("2026-11-30T10:00:00Z"),
        },
        {
          id: "l-recent",
          roadmapId: ai.id,
          slug: "evals",
          title: "Evals",
          status: "learning",
          statusUpdatedAt: new Date("2026-12-12T10:00:00Z"),
        },
      ],
    });

    const overview = await loadDigestOverview({ now });
    expect(overview.kind).toBe("ready");
    if (overview.kind !== "ready") return;

    expect(overview.dueCount).toBe(2);
    expect(overview.unscheduledCount).toBe(4);
    expect(overview.reviewableTotal).toBe(6);
    expect(overview.reviewItems.map((i) => i.id)).toEqual([
      "k-due-1",
      "k-due-2",
      "k-unsched-null",
      "k-unsched-code-only",
      "k-unsched-old",
      "k-unsched-newer",
    ]);
    expect(
      overview.reviewItems.find((i) => i.id === "k-unsched-code-only")?.prompt
    ).toBeNull();
    // Raw HTML content is never exposed in DTO
    expect("content" in overview.reviewItems[0]).toBe(false);
    expect(overview.nextUpcoming?.id).toBe("k-future");
    expect(overview.learningItems.map((i) => i.id)).toEqual([
      "l-stale",
      "l-recent",
    ]);
    expect(overview.learningItems[0].isStale).toBe(true);
    expect(overview.learningItems[1].isStale).toBe(false);

    // When a topic has no learning items, suggest target with met prerequisites
    await prisma.roadmapItem.createMany({
      data: [
        {
          id: "t-blocked",
          roadmapId: be.id,
          slug: "blocked-target",
          title: "Blocked Target",
          status: "target",
          order: 1,
        },
        {
          id: "t-ready",
          roadmapId: be.id,
          slug: "ready-target",
          title: "Ready Target",
          status: "target",
          order: 2,
        },
      ],
    });
    await prisma.knowledgeRelation.create({
      data: {
        fromLessonId: "l-stale", // learning != known -> blocks t-blocked
        toLessonId: "t-blocked",
        relationType: "prerequisite",
        status: "accepted",
      },
    });
    await prisma.knowledgeRelation.create({
      data: {
        fromLessonId: "k-due-1", // known -> t-ready has met prerequisites
        toLessonId: "t-ready",
        relationType: "prerequisite",
        status: "accepted",
      },
    });

    const beOverview = await loadDigestOverview({ topicSlug: "backend", now });
    expect(beOverview.kind).toBe("ready");
    if (beOverview.kind === "ready") {
      expect(beOverview.dueCount).toBe(1);
      expect(beOverview.unscheduledCount).toBe(2);
      expect(beOverview.suggestedTarget?.id).toBe("t-ready");
    }

    expect(updateSpy).not.toHaveBeenCalled();
    expect(createSpy).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("reconcileDigestLessons skips deleted, moved, already-reviewed, and promptless lessons", async () => {
    const now = new Date("2026-12-16T10:00:00Z");
    const ai = await prisma.roadmap.create({
      data: { slug: "ai", title: "AI", order: 1 },
    });
    const be = await prisma.roadmap.create({
      data: { slug: "be", title: "BE", order: 2 },
    });

    await prisma.roadmapItem.createMany({
      data: [
        {
          id: "ok-1",
          roadmapId: ai.id,
          slug: "ok-1",
          title: "Valid Lesson",
          status: "known",
          nextReviewAt: new Date("2026-12-15T00:00:00Z"),
          statusUpdatedAt: new Date("2026-12-10T00:00:00Z"),
          content:
            "<p>Đoạn trích hợp lệ có đủ độ dài để tiếp tục phiên ôn nhẩm.</p>",
        },
        {
          id: "reviewed-future",
          roadmapId: ai.id,
          slug: "reviewed-future",
          title: "Reviewed Elsewhere",
          status: "known",
          nextReviewAt: new Date("2026-12-19T00:00:00Z"),
          content: "<p>Bài đã được cập nhật lịch ôn ở tab khác.</p>",
        },
        {
          id: "moved-topic",
          roadmapId: be.id,
          slug: "moved-topic",
          title: "Moved Lesson",
          status: "known",
          content:
            "<p>Bài đã chuyển sang Topic khác ngoài bộ lọc hiện tại.</p>",
        },
        {
          id: "no-prompt",
          roadmapId: ai.id,
          slug: "no-prompt",
          title: "No Prompt",
          status: "known",
          content: "<pre><code>only code</code></pre>",
        },
      ],
    });

    const reconciled = await reconcileDigestLessons({
      ids: [
        "ok-1",
        "deleted-id",
        "reviewed-future",
        "moved-topic",
        "no-prompt",
      ],
      topicSlug: "ai",
      startedAt: "2026-12-16T09:00:00Z",
      now,
    });

    expect(reconciled.items.map((item) => item.id)).toEqual(["ok-1"]);
    expect(reconciled.skipped).toEqual({
      deleted: 1,
      reviewed: 1,
      movedOrInvalid: 1,
      noPrompt: 1,
    });
  });
});
