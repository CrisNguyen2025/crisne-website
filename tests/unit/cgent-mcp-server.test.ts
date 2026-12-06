import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createCgentMcpServer } from "@/packages/cgent-mcp/src/server";
import {
  extractProvenanceMarkerKeys,
  htmlToMarkdown,
  markdownToLessonHtml,
} from "@/packages/cgent-mcp/src/markdown";
import { resolveCgentConfig } from "@/packages/cgent-mcp/src/config";

const TEST_ENV = {
  CGENT_BASE_URL: "https://cgent.example.com/",
  CGENT_ADMIN_API_KEY: "secret-owner-key",
  CGENT_TIMEOUT_MS: "5000",
};

const PROV_UUID = "123e4567-e89b-12d3-a456-426614174000";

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
  const client = new Client({ name: "ide-test-client", version: "1.0.0" });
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
  const raw = blocks[0]?.text ?? "{}";
  return JSON.parse(raw);
}

describe("packages/cgent-mcp config & markdown helpers", () => {
  it("validates CGENT_BASE_URL and CGENT_ADMIN_API_KEY strictly", () => {
    expect(() => resolveCgentConfig({})).toThrow(/CGENT_BASE_URL/);
    expect(() => resolveCgentConfig({ CGENT_BASE_URL: "ftp://bad" })).toThrow(
      /http hoặc https/
    );
    expect(() =>
      resolveCgentConfig({ CGENT_BASE_URL: "https://cgent.example.com" })
    ).toThrow(/CGENT_ADMIN_API_KEY/);

    const cfg = resolveCgentConfig(TEST_ENV);
    expect(cfg).toEqual({
      baseUrl: "https://cgent.example.com",
      adminApiKey: "secret-owner-key",
      timeoutMs: 5000,
    });
  });

  it("converts CGent HTML (callouts, tables, code, provenance) to Markdown and back safely", () => {
    const html = [
      "<h2>Retrieval Pipeline</h2>",
      `<p>RRF merges BM25 and dense cosine.<span data-provenance-ref="${PROV_UUID}"></span></p>`,
      '<div class="callout callout-info"><div class="callout-content"><p>Keep latency under 200ms.</p></div></div>',
      '<pre><code class="language-ts">const k = 60;\n</code></pre>',
      "<table><tr><th>Mode</th><th>Latency</th></tr><tr><td>Hybrid</td><td>85ms</td></tr></table>",
    ].join("");

    expect(extractProvenanceMarkerKeys(html)).toEqual([PROV_UUID]);

    const mdClean = htmlToMarkdown(html);
    expect(mdClean).toContain("## Retrieval Pipeline");
    expect(mdClean).toContain("> [!INFO]");
    expect(mdClean).toContain("```ts\nconst k = 60;\n```");
    expect(mdClean).toContain("| Mode | Latency |");
    expect(mdClean).not.toContain("data-provenance-ref");

    const mdAnnotated = htmlToMarkdown(html, { annotateProvenance: true });
    expect(mdAnnotated).toContain("[prov:123e4567]");

    const roundTripHtml = markdownToLessonHtml(
      "## Guardrails\n\n> [!WARNING]\n> Confirm destructive actions.\n\n[Docs](https://example.com)"
    );
    expect(roundTripHtml).toContain("callout-warning");
    expect(roundTripHtml).toContain('target="_blank"');
    expect(roundTripHtml).toContain('rel="noopener noreferrer"');
  });
});

describe("CGent MCP Server — 9 tools over InMemoryTransport", () => {
  it("advertises exactly 9 tools (5 readOnlyHint=true, 4 readOnlyHint=false)", async () => {
    const fetchMock = vi.fn();
    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual([
        "cgent_get_owner_memories",
        "cgent_list_topics",
        "cgent_search_knowledge",
        "cgent_get_lesson",
        "cgent_get_action_queue",
        "cgent_save_lesson",
        "cgent_update_lesson_status",
        "cgent_save_owner_memory",
        "cgent_capture_news_url",
      ]);

      const readTools = tools.filter(
        (t) => t.annotations?.readOnlyHint === true
      );
      const changeTools = tools.filter(
        (t) => t.annotations?.readOnlyHint === false
      );
      expect(readTools).toHaveLength(5);
      expect(changeTools).toHaveLength(4);
    } finally {
      await close();
    }
  });

  it("falls back to /api/v1/search when Python /mcp/retrieve returns 503", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: "Roadmap Assistant is unavailable." }, 503)
      )
      .mockResolvedValueOnce(
        jsonResponse({
          lessons: [
            {
              id: "l-1",
              slug: "hybrid-search",
              title: "Hybrid Search",
              roadmapSlug: "ai-architecture",
              roadmapTitle: "AI Architecture",
              section: "Retrieval",
              snippet: "BM25 + Gemini 3072d",
            },
          ],
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const res = await client.callTool({
        name: "cgent_search_knowledge",
        arguments: { query: "BM25", topicSlug: "ai-architecture" },
      });
      const data = parseFirstText(res);
      expect(data.fallback_used).toBe("keyword");
      expect(data.items[0]).toMatchObject({
        lesson_id: "l-1",
        href: "/ai-architecture/hybrid-search",
      });

      const [firstUrl, firstInit] = fetchMock.mock.calls[0];
      expect(firstUrl).toBe(
        "https://cgent.example.com/api/roadmap-assistant/mcp/retrieve"
      );
      expect(
        (firstInit?.headers as Record<string, string>)["x-admin-key"]
      ).toBe("secret-owner-key");
    } finally {
      await close();
    }
  });

  it("falls back to /api/v1/roadmaps/signals when /mcp/action-queue is unreachable", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "Bad gateway" }, 502))
      .mockResolvedValueOnce(
        jsonResponse({
          contradicts: [
            {
              lessonId: "l-old",
              lessonSlug: "sdk-v1",
              title: "SDK v1",
              roadmapSlug: "ai",
              roadmapTitle: "AI",
              relatedLessonId: "l-new",
              relatedLessonSlug: "sdk-v2",
              relatedTitle: "SDK v2",
              status: "pending_review",
              note: "v2 split server package",
            },
          ],
          prerequisiteIds: [],
          pendingNewsCount: 5,
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const res = await client.callTool({
        name: "cgent_get_action_queue",
        arguments: { scope: "all" },
      });
      const data = parseFirstText(res);
      expect(data.degraded_signals_only).toBe(true);
      expect(data.pending_news_count).toBe(5);
      expect(data.contradicts[0].lesson_slug).toBe("sdk-v1");
    } finally {
      await close();
    }
  });

  it("protects Provenance markers on cgent_save_lesson: appends by default and blocks unconfirmed replace", async () => {
    const existingLesson = {
      id: "lesson-prov",
      slug: "rag-eval",
      title: "RAG Evaluation",
      description: "",
      section: "Evals",
      order: 1,
      content: `<p>Golden Set lives in Langfuse.<span data-provenance-ref="${PROV_UUID}"></span></p>`,
      status: "learning",
      statusUpdatedAt: null,
      reviewIntervalDays: null,
      nextReviewAt: null,
      easeScore: null,
      roadmapSlug: "ai-architecture",
      roadmapTitle: "AI Architecture",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-06T00:00:00Z",
    };

    const fetchMock = vi
      .fn()
      // 1st call: replace without confirmOverwrite -> GET lesson, then refused locally
      .mockResolvedValueOnce(jsonResponse({ item: existingLesson }))
      // 2nd call: default append -> GET lesson, then PATCH content
      .mockResolvedValueOnce(jsonResponse({ item: existingLesson }))
      .mockResolvedValueOnce(jsonResponse({ item: { id: "lesson-prov" } }));

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const refused = await client.callTool({
        name: "cgent_save_lesson",
        arguments: {
          topicSlug: "ai-architecture",
          title: "RAG Evaluation",
          lessonId: "rag-eval",
          writeMode: "replace",
          contentMarkdown: "## Replaced Body",
        },
      });
      expect((refused as { isError?: boolean }).isError).toBe(true);
      expect(
        (refused as { content: Array<{ text: string }> }).content[0]?.text ?? ""
      ).toContain("1 câu đang gắn Provenance");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const appended = await client.callTool({
        name: "cgent_save_lesson",
        arguments: {
          topicSlug: "ai-architecture",
          title: "RAG Evaluation",
          lessonId: "rag-eval",
          contentMarkdown: "## IDE Takeaway\n\nAlways run router holdout.",
        },
      });
      const data = parseFirstText(appended);
      expect(data).toMatchObject({
        action: "updated",
        writeMode: "append",
        preservedProvenanceMarkers: 1,
      });

      const patchBody = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
      expect(patchBody.content).toContain(`data-provenance-ref="${PROV_UUID}"`);
      expect(patchBody.content).toContain("<h2>IDE Takeaway</h2>");
    } finally {
      await close();
    }
  });

  it("executes status update, memory save, and news URL capture via Gateway routes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "l-42",
            slug: "mcp-protocol",
            title: "MCP Protocol",
            description: "",
            section: null,
            order: 1,
            content: null,
            status: "target",
            statusUpdatedAt: null,
            reviewIntervalDays: null,
            nextReviewAt: null,
            easeScore: null,
            roadmapSlug: "ai-architecture",
            roadmapTitle: "AI Architecture",
            createdAt: "2026-12-06T00:00:00Z",
            updatedAt: "2026-12-06T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          item: { id: "l-42", slug: "mcp-protocol", status: "known" },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          memory: {
            id: "mem-1",
            kind: "techstack",
            scopeTopicSlug: null,
            content: "Use @modelcontextprotocol/sdk v1 with zod 3.25",
            source: "explicit",
            status: "active",
            updatedAt: "2026-12-06T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { status: "queued", itemId: "news-1", jobId: "job-1" },
          202
        )
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const statusRes = parseFirstText(
        await client.callTool({
          name: "cgent_update_lesson_status",
          arguments: { lessonId: "mcp-protocol", status: "known" },
        })
      );
      expect(statusRes).toMatchObject({
        lessonId: "l-42",
        previousStatus: "target",
        status: "known",
      });

      const memRes = parseFirstText(
        await client.callTool({
          name: "cgent_save_owner_memory",
          arguments: {
            kind: "techstack",
            content: "Use @modelcontextprotocol/sdk v1 with zod 3.25",
          },
        })
      );
      expect(memRes.memory.id).toBe("mem-1");

      const newsRes = parseFirstText(
        await client.callTool({
          name: "cgent_capture_news_url",
          arguments: {
            url: "https://modelcontextprotocol.io/specification",
            tags: ["mcp"],
          },
        })
      );
      expect(newsRes.status).toBe("queued");
    } finally {
      await close();
    }
  });
});

describe("CGent MCP compiled stdio binary smoke test", () => {
  it("spawns dist/index.js over StdioClientTransport and completes handshake", async () => {
    const binPath = path.resolve(
      process.cwd(),
      "packages/cgent-mcp/dist/index.js"
    );
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [binPath],
      env: {
        PATH: process.env.PATH ?? "",
        CGENT_BASE_URL: "https://cgent.example.com",
        CGENT_ADMIN_API_KEY: "smoke-key",
      },
    });
    const client = new Client({ name: "stdio-smoke", version: "1.0.0" });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(9);
    } finally {
      await client.close();
    }
  });
});
