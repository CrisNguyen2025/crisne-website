// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { POST as draftLessonPost } from "@/app/api/news/draft-lesson/route";

const jsonReq = (body: unknown) =>
  new NextRequest("http://localhost/api/news/draft-lesson", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });

async function cleanAll() {
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
}

async function seedLessonAndItem() {
  const roadmap = await prisma.roadmap.create({
    data: { slug: "ai-agents", title: "AI Agents" },
  });
  const lesson = await prisma.roadmapItem.create({
    data: {
      roadmapId: roadmap.id,
      slug: "tool-use",
      title: "Tool Use",
      section: "Nền tảng",
      content: "<h2>Tổng quan</h2><p>Cơ bản.</p><h2>Kiến trúc</h2><p>Chi tiết.</p>",
      status: "target",
    },
  });
  const item = await prisma.newsItem.create({
    data: {
      sourceUrl: "https://example.com/mcp",
      canonicalUrl: "https://example.com/mcp",
      domain: "example.com",
      platform: "article",
      origin: "manual",
      title: "MCP Tool Patterns",
      ingestStatus: "ready",
      reviewStatus: "published",
      isSaved: true,
    },
  });
  return { roadmap, lesson, item };
}

describe("POST /api/news/draft-lesson", () => {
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

  it("returns 401 when caller lacks write access", async () => {
    writeAccess.requireWriteAccess.mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const res = await draftLessonPost(
      jsonReq({
        mode: "create_lesson",
        roadmapSlug: "ai-agents",
        title: "New",
        statements: [{ id: "S1", newsItemId: "n1", text: "Hello" }],
      })
    );
    expect(res.status).toBe(401);
  });

  it("returns 404 when target lesson does not exist", async () => {
    const res = await draftLessonPost(
      jsonReq({
        mode: "append_to_lesson",
        lessonId: "missing-lesson-id",
        title: "Tool Use",
        statements: [{ id: "S1", newsItemId: "n1", text: "Hello" }],
      })
    );
    expect(res.status).toBe(404);
  });

  it("returns mode=draft with mapped camelCase payload on Abot 200", async () => {
    const { lesson, item } = await seedLessonAndItem();
    vi.stubEnv("RAG_SERVICE_URL", "http://127.0.0.1:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "test-key");
    vi.stubEnv("CBOT_READONLY_MODE", "false");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            sections: [
              {
                placement: "existing_h2",
                heading: "Kiến trúc",
                blocks: [
                  {
                    subheading: "MCP",
                    text: "Chuẩn hoá tool call.",
                    statement_ids: ["S1"],
                  },
                ],
              },
            ],
            skipped: [],
            trace_id: "trace-123",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    const res = await draftLessonPost(
      jsonReq({
        mode: "append_to_lesson",
        lessonId: lesson.id,
        title: lesson.title,
        statements: [{ id: "S1", newsItemId: item.id, text: "MCP chuẩn hoá tool call." }],
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.mode).toBe("draft");
    expect(json.lessonContent).toContain("<h2>Kiến trúc</h2>");
    expect(json.draft.traceId).toBe("trace-123");
    expect(json.draft.sections[0].placement).toBe("existing_h2");
    expect(json.draft.sections[0].blocks[0].statementIds).toEqual(["S1"]);
  });

  it("maps structured block fields (kind, items, calloutTone, language) from Abot", async () => {
    const { lesson, item } = await seedLessonAndItem();
    vi.stubEnv("RAG_SERVICE_URL", "http://127.0.0.1:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "test-key");
    vi.stubEnv("CBOT_READONLY_MODE", "false");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            sections: [
              {
                placement: "existing_h2",
                heading: "Kiến trúc",
                blocks: [
                  {
                    kind: "bullet_list",
                    text: "- Điểm A\n- Điểm B",
                    items: ["Điểm A", "Điểm B"],
                    statement_ids: ["S1"],
                  },
                  {
                    kind: "callout",
                    callout_tone: "warning",
                    text: "Lưu ý quan trọng.",
                    statement_ids: ["S1"],
                  },
                ],
              },
            ],
            skipped: [],
            trace_id: "trace-struct",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    const res = await draftLessonPost(
      jsonReq({
        mode: "append_to_lesson",
        lessonId: lesson.id,
        title: lesson.title,
        statements: [{ id: "S1", newsItemId: item.id, text: "Nội dung." }],
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.draft.sections[0].blocks[0]).toMatchObject({
      kind: "bullet_list",
      items: ["Điểm A", "Điểm B"],
    });
    expect(json.draft.sections[0].blocks[1]).toMatchObject({
      kind: "callout",
      calloutTone: "warning",
    });
  });

  it("converts unmatched existing_h2 heading to new_h2", async () => {
    const { lesson, item } = await seedLessonAndItem();
    vi.stubEnv("RAG_SERVICE_URL", "http://127.0.0.1:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "test-key");
    vi.stubEnv("CBOT_READONLY_MODE", "false");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            sections: [
              {
                placement: "existing_h2",
                heading: "Mục Không Tồn Tại",
                blocks: [{ text: "Nội dung.", statement_ids: ["S1"] }],
              },
            ],
            skipped: [],
            trace_id: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    const res = await draftLessonPost(
      jsonReq({
        mode: "append_to_lesson",
        lessonId: lesson.id,
        title: lesson.title,
        statements: [{ id: "S1", newsItemId: item.id, text: "Nội dung." }],
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.mode).toBe("draft");
    expect(json.draft.sections[0].placement).toBe("new_h2");
  });

  it("falls back to mode=raw on Abot 404, 422, timeout, and invalid schema", async () => {
    const { lesson, item } = await seedLessonAndItem();
    vi.stubEnv("RAG_SERVICE_URL", "http://127.0.0.1:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "test-key");
    vi.stubEnv("CBOT_READONLY_MODE", "false");

    const cases: Array<{ mock: ReturnType<typeof vi.fn>; expectedReason: string }> = [
      {
        mock: vi.fn().mockResolvedValue(new Response("Not found", { status: 404 })),
        expectedReason: "unavailable",
      },
      {
        mock: vi.fn().mockResolvedValue(new Response("Invalid", { status: 422 })),
        expectedReason: "invalid_draft",
      },
      {
        mock: vi.fn().mockRejectedValue(Object.assign(new Error("Timeout"), { name: "TimeoutError" })),
        expectedReason: "timeout",
      },
      {
        mock: vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ wrong: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        ),
        expectedReason: "invalid_draft",
      },
    ];

    for (const c of cases) {
      vi.stubGlobal("fetch", c.mock);
      const res = await draftLessonPost(
        jsonReq({
          mode: "append_to_lesson",
          lessonId: lesson.id,
          title: lesson.title,
          statements: [{ id: "S1", newsItemId: item.id, text: "Nội dung." }],
        })
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.mode).toBe("raw");
      expect(json.reason).toBe(c.expectedReason);
      expect(json.lessonContent).toContain("<h2>Tổng quan</h2>");
    }
  });

  it("short-circuits to mode=raw with zero upstream fetches when CBOT_READONLY_MODE is enabled or unset", async () => {
    const { lesson, item } = await seedLessonAndItem();
    vi.stubEnv("RAG_SERVICE_URL", "http://127.0.0.1:8000");
    vi.stubEnv("RAG_INTERNAL_KEY", "test-key");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const res = await draftLessonPost(
      jsonReq({
        mode: "append_to_lesson",
        lessonId: lesson.id,
        title: lesson.title,
        statements: [{ id: "S1", newsItemId: item.id, text: "Nội dung." }],
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.mode).toBe("raw");
    expect(json.reason).toBe("unavailable");
    expect(json.lessonContent).toContain("<h2>Tổng quan</h2>");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
