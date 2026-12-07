import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createCgentMcpServer } from "@/packages/cgent-mcp/src/server";

const TEST_ENV = {
  CGENT_BASE_URL: "https://cgent.example.com/",
  CGENT_ADMIN_API_KEY: "secret-owner-key",
  CGENT_TIMEOUT_MS: "5000",
};

const LESSON_A_UUID = "01a2090f-e9e2-7202-856d-614ee2dd61de";
const LESSON_B_UUID = "01a2187e-f81d-7d82-b85a-13ea4ce739e8";
const LESSON_C_UUID = "01a22999-aaaa-7777-8888-13ea4ce739e9";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function setupInMemoryMcp(fetchMock: ReturnType<typeof vi.fn>) {
  const server = createCgentMcpServer({
    env: TEST_ENV,
    fetchImpl: fetchMock as unknown as typeof fetch,
  });
  const client = new Client({ name: "domain-sync-client", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

function parseFirstText(result: Awaited<ReturnType<Client["callTool"]>>) {
  const blocks =
    (result as { content?: Array<{ type: string; text?: string }> }).content ??
    [];
  return JSON.parse(blocks[0]?.text ?? "{}");
}

describe("CGent MCP Domain Sync (ADR-0029) — Sections, Relations, Rovo Memory & News Provenance", () => {
  it("manages Sections (create, rename, dissolve, reorder_sections) and partial Lesson reordering", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            section: {
              id: "sec-1",
              title: "Foundations",
              description: "Core concepts",
              order: 1,
            },
          },
          201
        )
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          renamed: 3,
          section: "Core Foundations",
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, dissolved: 2 }))
      .mockResolvedValueOnce(
        jsonResponse({
          sections: ["Core Foundations", "Implicit Advanced", "Appendix"],
          sectionRecords: [
            {
              id: "sec-1",
              title: "Core Foundations",
              description: null,
              order: 1,
            },
            { id: "sec-3", title: "Appendix", description: null, order: 2 },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            section: {
              id: "sec-2",
              title: "Implicit Advanced",
              description: null,
              order: 3,
            },
          },
          201
        )
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, reordered: 3 }))
      .mockResolvedValueOnce(
        jsonResponse({
          roadmap: {
            id: "t-1",
            slug: "ai-agent",
            title: "Ai Agent",
            description: null,
            isLocked: false,
          },
          sections: ["Core Foundations"],
          items: [
            {
              id: LESSON_A_UUID,
              slug: "intro",
              title: "Intro",
              description: "",
              section: "Core Foundations",
              order: 1,
              hasContent: true,
            },
            {
              id: LESSON_B_UUID,
              slug: "tool-calling",
              title: "Tool Calling",
              description: "",
              section: "Core Foundations",
              order: 2,
              hasContent: true,
            },
            {
              id: LESSON_C_UUID,
              slug: "evals",
              title: "Evals",
              description: "",
              section: "Core Foundations",
              order: 3,
              hasContent: true,
            },
          ],
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }));

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const created = parseFirstText(
        await client.callTool({
          name: "cgent_manage_sections",
          arguments: {
            action: "create",
            topicSlug: "ai-agent",
            title: "Foundations",
            description: "Core concepts",
          },
        })
      );
      expect(created).toMatchObject({
        action: "created_section",
        section: { id: "sec-1", title: "Foundations" },
      });

      const renamed = parseFirstText(
        await client.callTool({
          name: "cgent_manage_sections",
          arguments: {
            action: "rename",
            topicSlug: "ai-agent",
            from: "Foundations",
            to: "Core Foundations",
          },
        })
      );
      expect(renamed).toMatchObject({
        action: "renamed_section",
        section: "Core Foundations",
        updatedLessons: 3,
      });

      const dissolved = parseFirstText(
        await client.callTool({
          name: "cgent_manage_sections",
          arguments: {
            action: "dissolve",
            topicSlug: "ai-agent",
            title: "Legacy Drafts",
          },
        })
      );
      expect(dissolved).toMatchObject({
        action: "dissolved_section",
        unassignedLessons: 2,
      });

      const reorderedSec = parseFirstText(
        await client.callTool({
          name: "cgent_manage_sections",
          arguments: {
            action: "reorder_sections",
            topicSlug: "ai-agent",
            orderedSections: ["Implicit Advanced", "Core Foundations"],
          },
        })
      );
      expect(reorderedSec).toMatchObject({
        action: "reordered_sections",
        orderedSectionIds: ["sec-2", "sec-1", "sec-3"],
      });

      const reorderedLessons = parseFirstText(
        await client.callTool({
          name: "cgent_manage_sections",
          arguments: {
            action: "reorder_lessons",
            topicSlug: "ai-agent",
            orderedLessons: ["evals", "intro"],
          },
        })
      );
      expect(reorderedLessons).toMatchObject({
        action: "reordered_lessons",
        orderedLessonIds: [LESSON_C_UUID, LESSON_A_UUID, LESSON_B_UUID],
      });
    } finally {
      await close();
    }
  });

  it("manages KnowledgeRelation links (upsert, contradicts status resolution, remove, self-link guard)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: LESSON_B_UUID,
            slug: "sdk-v2",
            title: "SDK v2",
            description: "",
            section: null,
            order: 2,
            content: null,
            status: "known",
            statusUpdatedAt: null,
            reviewIntervalDays: null,
            nextReviewAt: null,
            easeScore: null,
            roadmapSlug: "ai-agent",
            roadmapTitle: "Ai Agent",
            createdAt: "2026-12-07T00:00:00Z",
            updatedAt: "2026-12-07T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ created: true }, 201))
      .mockResolvedValueOnce(
        jsonResponse({ updated: true, status: "accepted" })
      )
      .mockResolvedValueOnce(jsonResponse({ deleted: true }));

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const selfRel = await client.callTool({
        name: "cgent_manage_lesson_relation",
        arguments: {
          lessonId: LESSON_A_UUID,
          targetLessonId: LESSON_A_UUID,
          relationType: "relates",
        },
      });
      expect((selfRel as { isError?: boolean }).isError).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();

      const upserted = parseFirstText(
        await client.callTool({
          name: "cgent_manage_lesson_relation",
          arguments: {
            action: "upsert",
            lessonId: LESSON_A_UUID,
            targetLessonId: "sdk-v2",
            relationType: "contradicts",
            note: "v2 removes legacy transport",
          },
        })
      );
      expect(upserted).toMatchObject({
        action: "upserted_relation",
        lessonId: LESSON_A_UUID,
        targetLessonId: LESSON_B_UUID,
        relationType: "contradicts",
      });

      const resolved = parseFirstText(
        await client.callTool({
          name: "cgent_manage_lesson_relation",
          arguments: {
            action: "update_status",
            lessonId: LESSON_A_UUID,
            targetLessonId: LESSON_B_UUID,
            relationType: "contradicts",
            status: "accepted",
          },
        })
      );
      expect(resolved).toMatchObject({
        action: "updated_relation_status",
        status: "accepted",
      });

      const removed = parseFirstText(
        await client.callTool({
          name: "cgent_manage_lesson_relation",
          arguments: {
            action: "remove",
            lessonId: LESSON_A_UUID,
            targetLessonId: LESSON_B_UUID,
            relationType: "contradicts",
          },
        })
      );
      expect(removed).toMatchObject({
        action: "removed_relation",
        deleted: true,
      });
    } finally {
      await close();
    }
  });

  it("supports full Rovo Owner Memory lifecycle (pending filter, approve, archive, and confirmed delete)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          memories: [
            {
              id: "mem-pending-1",
              kind: "preference",
              scopeTopicSlug: null,
              content: "Ưu tiên Vitest hơn Jest cho monorepo TypeScript",
              source: "suggested",
              status: "pending",
              replacesMemoryId: "mem-old-1",
              updatedAt: "2026-12-07T00:00:00Z",
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          memory: {
            id: "mem-pending-1",
            kind: "preference",
            scopeTopicSlug: null,
            content: "Ưu tiên Vitest hơn Jest cho monorepo TypeScript",
            source: "suggested",
            status: "active",
            replacesMemoryId: "mem-old-1",
            updatedAt: "2026-12-07T01:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          memory: {
            id: "mem-pending-1",
            kind: "preference",
            scopeTopicSlug: null,
            content: "Ưu tiên Vitest hơn Jest cho monorepo TypeScript",
            source: "suggested",
            status: "archived",
            updatedAt: "2026-12-07T02:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const pendingList = parseFirstText(
        await client.callTool({
          name: "cgent_get_owner_memories",
          arguments: { status: "pending", origin: "auto" },
        })
      );
      expect(pendingList.count).toBe(1);
      expect(String(fetchMock.mock.calls[0][0])).toContain("status=pending");
      expect(String(fetchMock.mock.calls[0][0])).toContain("origin=auto");

      const approved = parseFirstText(
        await client.callTool({
          name: "cgent_save_owner_memory",
          arguments: {
            memoryId: "mem-pending-1",
            status: "active",
          },
        })
      );
      expect(approved).toMatchObject({
        action: "updated",
        memory: { id: "mem-pending-1", status: "active" },
      });

      const archived = parseFirstText(
        await client.callTool({
          name: "cgent_save_owner_memory",
          arguments: {
            memoryId: "mem-pending-1",
            status: "archived",
            scopeTopicSlug: "",
          },
        })
      );
      expect(archived.memory.status).toBe("archived");
      const archivePatch = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
      expect(archivePatch).toEqual({
        status: "archived",
        scopeTopicSlug: null,
      });

      const unconfirmedDel = await client.callTool({
        name: "cgent_save_owner_memory",
        arguments: {
          action: "delete",
          memoryId: "mem-pending-1",
        },
      });
      expect((unconfirmedDel as { isError?: boolean }).isError).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(3);

      const deleted = parseFirstText(
        await client.callTool({
          name: "cgent_save_owner_memory",
          arguments: {
            action: "delete",
            memoryId: "mem-pending-1",
            confirmDelete: true,
          },
        })
      );
      expect(deleted).toEqual({
        action: "deleted",
        memoryId: "mem-pending-1",
      });
    } finally {
      await close();
    }
  });

  it("browses /news stripping publicationToken, triages items, and distills NewsItem to Lesson with statement-level Provenance", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              id: "news-ready-1",
              title: "MCP Streamable HTTP & Stdio Spec",
              sourceUrl: "https://modelcontextprotocol.io/spec",
              canonicalUrl: "https://modelcontextprotocol.io/spec",
              domain: "modelcontextprotocol.io",
              platform: "article",
              origin: "manual",
              author: "Anthropic",
              tldr: "Defines stdio and streamable HTTP transports.",
              takeaways: ["Stdio stays local-first."],
              tags: ["mcp"],
              personalNote: "Distill into Agent Tools",
              ingestStatus: "ready",
              reviewStatus: "draft",
              readState: "unread",
              isSaved: true,
              extractionMethod: "article",
              extractionError: null,
              publishedAt: "2026-12-06T00:00:00Z",
              archivedAt: null,
              compactSummary: null,
              linkedLessons: [],
              publicationToken: "secret-unlisted-pub-token-must-strip",
              createdAt: "2026-12-06T00:00:00Z",
              updatedAt: "2026-12-06T00:00:00Z",
            },
          ],
          counts: { inbox: 1, ready: 1 },
          hasMore: false,
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "news-ready-1",
            title: "MCP Streamable HTTP & Stdio Spec",
            sourceUrl: "https://modelcontextprotocol.io/spec",
            canonicalUrl: "https://modelcontextprotocol.io/spec",
            domain: "modelcontextprotocol.io",
            platform: "article",
            origin: "manual",
            author: "Anthropic",
            tldr: "Defines stdio and streamable HTTP transports.",
            takeaways: ["Stdio stays local-first.", "Use readOnlyHint."],
            summaryMeta: { readingMinutes: 4 },
            tags: ["mcp"],
            personalNote: "Distill into Agent Tools",
            ingestStatus: "ready",
            reviewStatus: "draft",
            readState: "unread",
            isSaved: true,
            extractionMethod: "article",
            extractionError: null,
            publishedAt: "2026-12-06T00:00:00Z",
            archivedAt: null,
            compactSummary: null,
            linkedLessons: [],
            publicationToken: "secret-unlisted-pub-token-must-strip",
            createdAt: "2026-12-06T00:00:00Z",
            updatedAt: "2026-12-06T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ updated: 1 }))
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: LESSON_A_UUID,
            slug: "mcp-architecture",
            title: "MCP Architecture",
            description: "",
            section: null,
            order: 1,
            content: "<h2>Transports</h2><p>Existing.</p>",
            status: "learning",
            statusUpdatedAt: null,
            reviewIntervalDays: null,
            nextReviewAt: null,
            easeScore: null,
            roadmapSlug: "agent-skills",
            roadmapTitle: "Agent Tools (Skills/Plugins)",
            createdAt: "2026-12-06T00:00:00Z",
            updatedAt: "2026-12-06T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          lesson: {
            id: LESSON_A_UUID,
            slug: "mcp-architecture",
            roadmapSlug: "agent-skills",
          },
          provenanceCount: 1,
          archivedCount: 1,
          relocatedSections: ["Transports"],
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const feed = parseFirstText(
        await client.callTool({
          name: "cgent_list_news",
          arguments: { view: "inbox", ingestStatus: "ready" },
        })
      );
      expect(feed.count).toBe(1);
      expect(feed.items[0].id).toBe("news-ready-1");
      expect(feed.items[0]).not.toHaveProperty("publicationToken");

      const detail = parseFirstText(
        await client.callTool({
          name: "cgent_list_news",
          arguments: { newsItemId: "news-ready-1" },
        })
      );
      expect(detail.item.takeaways).toHaveLength(2);
      expect(detail.item).not.toHaveProperty("publicationToken");

      const triaged = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "triage",
            newsItemIds: ["news-ready-1"],
            triageAction: "save",
          },
        })
      );
      expect(triaged).toMatchObject({
        action: "triaged_news",
        triageAction: "save",
        count: 1,
      });

      const distilled = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "append_to_lesson",
            topicSlug: "agent-skills",
            lessonId: "mcp-architecture",
            sources: [
              {
                newsItemId: "news-ready-1",
                compactSummary: "MCP stdio & streamable HTTP transport rules",
                statements: [
                  {
                    text: "Local IDE integrations prefer stdio transport for zero-port overhead.",
                    excerpt: "Stdio stays local-first.",
                  },
                ],
              },
            ],
            relatedLessons: [{ lessonId: LESSON_B_UUID, type: "prerequisite" }],
            draft: {
              sections: [
                {
                  placement: "existing_h2",
                  heading: "Transports",
                  blocks: [
                    {
                      kind: "paragraph",
                      text: "Local IDE integrations prefer stdio transport for zero-port overhead.",
                      statementIds: ["S1"],
                    },
                  ],
                },
              ],
            },
          },
        })
      );
      expect(distilled).toMatchObject({
        action: "append_to_lesson",
        href: "/agent-skills/mcp-architecture",
        provenanceCount: 1,
        archivedCount: 1,
        relocatedSections: ["Transports"],
      });

      const batchBody = JSON.parse(String(fetchMock.mock.calls[4][1]?.body));
      expect(batchBody).toMatchObject({
        mode: "append_to_lesson",
        lessonId: LESSON_A_UUID,
        relatedLessons: [{ lessonId: LESSON_B_UUID, type: "prerequisite" }],
      });
      expect(batchBody.sources[0].statements[0]).toMatchObject({
        statementId: "S1",
        authorType: "ai_assisted",
      });
    } finally {
      await close();
    }
  });

  it("handles real /api/v1/search SearchLessonHit shape (topicSlug, matchedHeading, snippet object, limit <= 20)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "Not found" }, 404))
      .mockResolvedValueOnce(
        jsonResponse({
          query: "use cache",
          scope: "lessons",
          isZeroQuery: false,
          topics: [],
          lessons: [
            {
              id: LESSON_A_UUID,
              slug: "mo-hinh-cache-components-use-cache-cachelife-cachetag",
              title:
                "Mô hình Cache Components: 'use cache', cacheLife & cacheTag",
              topicSlug: "nextjs",
              topicTitle: "Next.js",
              section:
                "Data Fetching, Streaming & Cache Components (use cache)",
              status: "learning",
              href: "/nextjs/mo-hinh-cache-components-use-cache-cachelife-cachetag",
              matchedHeading: "Cơ chế hoạt động",
              snippet: {
                text: "Directive 'use cache' sinh khóa tự động từ tham số serialize.",
                highlightStart: 10,
                highlightEnd: 21,
              },
            },
          ],
          news: [],
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const hits = parseFirstText(
        await client.callTool({
          name: "cgent_search_knowledge",
          arguments: { query: "use cache", topicSlug: "nextjs", limit: 15 },
        })
      );
      expect(String(fetchMock.mock.calls[1][0])).toContain("limit=20");
      expect(hits.items).toHaveLength(1);
      expect(hits.items[0]).toMatchObject({
        topic_slug: "nextjs",
        topic_title: "Next.js",
        href: "/nextjs/mo-hinh-cache-components-use-cache-cachelife-cachetag",
        passages: [
          {
            heading: "Cơ chế hoạt động",
            text: "Directive 'use cache' sinh khóa tự động từ tham số serialize.",
          },
        ],
      });
    } finally {
      await close();
    }
  });
});
