import { practiceFixtures } from "../fixtures/digest-practice";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createCgentMcpServer } from "@/packages/cgent-mcp/src/server";
import {
  appendOrMergeLessonHtml,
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
      "# Guardrails\n\n## Quy tắc chính\n\n> [!WARNING]\n> Confirm destructive actions.\n\n```bash\n# keep bash comment\nyarn mcp:build\n```\n\n[Docs](https://example.com)",
      { lessonTitle: "Guardrails" }
    );
    expect(roundTripHtml).not.toContain("<h1");
    expect(roundTripHtml).toContain("<h2>Quy tắc chính</h2>");
    expect(roundTripHtml).toContain(
      '<blockquote data-callout-type="warning" class="callout callout-warning">'
    );
    expect(roundTripHtml).toContain("# keep bash comment");
    expect(roundTripHtml).toContain('target="_blank"');
    expect(roundTripHtml).toContain('rel="noopener noreferrer"');

    // Lexical CalloutNode <blockquote data-callout-type="..."> round-trips back to [!WARNING]
    const backToMd = htmlToMarkdown(roundTripHtml);
    expect(backToMd).toContain("> [!WARNING]");

    // Shifting non-matching # H1 down to <h2> so TOC & RAG chunks index every section
    const shiftedHtml = markdownToLessonHtml("# Tổng quan\n\n## Chi tiết", {
      lessonTitle: "Bài Khác",
    });
    expect(shiftedHtml).toContain("<h2>Tổng quan</h2>");
    expect(shiftedHtml).toContain("<h3>Chi tiết</h3>");

    // Merging into an existing <h2> preserves Provenance markers without <hr> clutter
    const merged = appendOrMergeLessonHtml(
      `<h2>Tổng quan</h2><p>Ý gốc.<span data-provenance-ref="${PROV_UUID}"></span></p><h2>Lưu ý</h2><p>Cuối.</p>`,
      "<h2>Tổng quan</h2><p>Ý nối thêm từ IDE.</p>",
      "Tổng quan"
    );
    expect(merged.mergedIntoH2).toBe(true);
    expect(merged.html).toContain(
      `<p>Ý gốc.<span data-provenance-ref="${PROV_UUID}"></span></p>\n<p>Ý nối thêm từ IDE.</p>\n<h2>Lưu ý</h2>`
    );
    expect(merged.html).not.toContain("<hr>");
  });

  it("keeps a code block's language across the Lexical editor (pre data-language) and Markdown", () => {
    const html = markdownToLessonHtml(
      "## Cơ chế\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```\nplain\n```"
    );
    expect(html).toContain('<pre data-language="mermaid"><code class="language-mermaid">');
    // A block without a language stays a bare <pre>
    expect(html).toContain("<pre><code>plain");

    // HTML exported by the Lexical CodeNode: language only on <pre>, lines split by <br>
    const lexicalHtml =
      '<pre class="code" spellcheck="false" data-language="mermaid"><span>flowchart LR</span><br><span>  A --&gt; B</span></pre>';
    expect(htmlToMarkdown(lexicalHtml)).toBe("```mermaid\nflowchart LR\n  A --> B\n```");
  });

  it("keeps inline code that looks like HTML tags when reading Lesson HTML back to Markdown", () => {
    const html = markdownToLessonHtml(
      [
        "## Tổng quan",
        "",
        "Khai báo vùng chờ bằng `<Suspense>` và so sánh `a &lt; b`.",
        "",
        "### Modal dùng `<dialog>` native",
        "",
        "- Đừng dùng `<div onClick>` cho nút",
        "",
        "| Cần | Dùng |",
        "| --- | --- |",
        "| Hành động | `<button>` |",
        "",
        "> [!WARNING]",
        "> Không bọc `<input>` có kiểm soát trong startTransition.",
      ].join("\n")
    );

    const md = htmlToMarkdown(html);
    expect(md).toContain("bằng `<Suspense>` và so sánh `a &lt; b`.");
    expect(md).toContain("### Modal dùng `<dialog>` native");
    expect(md).toContain("- Đừng dùng `<div onClick>` cho nút");
    expect(md).toContain("| Hành động | `<button>` |");
    expect(md).toContain("> Không bọc `<input>` có kiểm soát trong startTransition.");
  });

  it("keeps links, bold and italic inside callouts and table cells when reading Lesson HTML back to Markdown", () => {
    const source = [
      "## Nguồn [spec](https://go.dev/ref/spec)",
      "",
      "| Chủ đề | Nguồn |",
      "| --- | --- |",
      "| **Memory Model** | [go.dev/ref/mem](https://go.dev/ref/mem) |",
      "",
      "> [!INFO]",
      "> **Dùng `wg.Go`** thay *Add/Done*, xem [`wg.Go`](https://go.dev/doc/go1.25?a=1&b=2#sync).",
    ].join("\n");

    const md = htmlToMarkdown(markdownToLessonHtml(source));
    expect(md).toContain("| **Memory Model** | [go.dev/ref/mem](https://go.dev/ref/mem) |");
    expect(md).toContain("> **Dùng `wg.Go`** thay *Add/Done*, xem [`wg.Go`](https://go.dev/doc/go1.25?a=1&b=2#sync).");
    // Headings stay plain text: replace_h2 matches targetSectionH2 against the heading text
    expect(md).toContain("## Nguồn spec");
    // Reading, then writing back, must not lose the links
    expect(htmlToMarkdown(markdownToLessonHtml(md))).toBe(md);
  });
});

describe("CGent MCP Server — 23 tools over InMemoryTransport", () => {
  it("reads and saves an approved Digest set through the Owner gateway", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({revision: 1}));
    const {client, close} = await setupInMemoryMcp(fetchMock);
    try {
      const lessonId = "lesson-1";
      await client.callTool({name: "cgent_get_lesson_practice", arguments: {lessonId}});
      const args = {lessonId, questions: practiceFixtures[0].questions,
        schemaVersion: 1, sourceHash: "a".repeat(64), expectedRevision: 0};
      const denied = await client.callTool({name: "cgent_save_lesson_practice", arguments: args});
      expect(denied.isError).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const result = await client.callTool({name: "cgent_save_lesson_practice",
        arguments: {...args, confirmReviewed: true}});
      expect(result.isError).toBeFalsy();
      expect(String(fetchMock.mock.calls[1][0])).toContain("/api/v1/roadmaps/items/lesson-1/practice");
      expect(fetchMock.mock.calls[1][1].method).toBe("PUT");
    } finally {
      await close();
    }
  });

  it("advertises exactly 24 tools (8 readOnlyHint=true, 16 readOnlyHint=false)", async () => {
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
        "cgent_list_news",
        "cgent_read_publication",
        "cgent_save_topic",
        "cgent_delete_topic",
        "cgent_save_lesson",
        "cgent_update_lesson_status",
        "cgent_delete_lesson",
        "cgent_manage_sections",
        "cgent_manage_lesson_relation",
        "cgent_extract_news",
        "cgent_update_news_summary",
        "cgent_analyze_news",
        "cgent_process_news_batch",
        "cgent_manage_news_sources",
        "cgent_save_owner_memory",
        "cgent_capture_news_url",
        "cgent_distill_news_to_lesson",
        "cgent_get_lesson_practice",
        "cgent_save_lesson_practice",
      ]);

      const readTools = tools.filter(
        (t) => t.annotations?.readOnlyHint === true
      );
      const changeTools = tools.filter(
        (t) => t.annotations?.readOnlyHint === false
      );
      expect(readTools).toHaveLength(8);
      expect(changeTools).toHaveLength(16);
    } finally {
      await close();
    }
  });

  it("forwards agent filters, revisions, source settings and extraction through MCP", async()=>{
    const fetchMock=vi.fn().mockImplementation(async()=>jsonResponse({items:[]}));
    const {client,close}=await setupInMemoryMcp(fetchMock);
    try{
      const ref={newsItemId:"news-1",expectedUpdatedAt:"2026-12-16T00:00:00.000Z"};
      const item={...ref,title:"News test",tldr:"Summary from agent",takeaways:["Source verified"],tags:["news"]};
      const calls=[
        ["cgent_list_news",{view:"all",agentState:"unprocessed"}],
        ["cgent_extract_news",ref],
        ["cgent_process_news_batch",{items:[item]}],
        ["cgent_update_news_summary",item],
        ["cgent_analyze_news",{...item,replaceReady:true}],
        ["cgent_manage_news_sources",{action:"update",sourceId:"rss",fetchHour:12}],
      ] as const;
      for(const [name,args] of calls){
        const result=await client.callTool({name,arguments:args});
        expect(result.isError).not.toBe(true);
      }
      expect(String(fetchMock.mock.calls[0][0])).toContain("agentState=unprocessed");
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({action:"extract",item:ref});
      expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({action:"analyze",items:[item]});
      expect(JSON.parse(fetchMock.mock.calls[5][1].body)).toEqual({fetchHour:12});
      const prompt=await client.getPrompt({name:"cgent-process-news",arguments:{scope:"failed"}});
      expect(JSON.stringify(prompt.messages)).toContain("agentState=failed");
      // Default: only what the Owner staged, never everything the cron collected
      const byDefault=await client.getPrompt({name:"cgent-process-news",arguments:{}});
      expect(JSON.stringify(byDefault.messages)).toContain("view=staged");
      expect(JSON.stringify(byDefault.messages)).not.toContain("agentState=");
    } finally{await close();}
  });

  it("sends the Agent CQRS mutation contract as server instructions on initialize", async () => {
    const fetchMock = vi.fn();
    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const instructions = client.getInstructions() ?? "";
      expect(instructions).toContain("ADR-0031");
      expect(instructions).toContain("cgent://contracts/editorial");
      expect(instructions).toContain("confirmDelete=true");
      expect(instructions).toContain("useCbotDraft=false");

      // Every tool the contract names must still exist, so a rename cannot leave the instructions stale
      const { tools } = await client.listTools();
      const toolNames = new Set(tools.map((t) => t.name));
      const referenced = instructions.match(/cgent_[a-z_]+/g) ?? [];
      expect(referenced.length).toBeGreaterThan(0);
      for (const name of referenced) {
        expect(toolNames.has(name)).toBe(true);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });

  it("forwards an Agent-Authored summary on cgent_capture_news_url and rejects a half summary (ADR-0035)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { status: "queued", item: { id: "news-agent-1" }, jobId: "job-x" },
          202
        )
      );
    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const tldr = "Hugging Face là kho model và dataset dùng chung cho AI.";
      const takeaways = ["Model Hub lưu trọng số kèm model card."];
      const res = parseFirstText(
        await client.callTool({
          name: "cgent_capture_news_url",
          arguments: { url: "https://huggingface.co/", tldr, takeaways },
        })
      );
      expect(res).toMatchObject({ status: "queued", itemId: "news-agent-1" });
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe("https://cgent.example.com/api/ingest");
      expect(JSON.parse(String(init.body))).toMatchObject({
        url: "https://huggingface.co/",
        tldr,
        takeaways,
      });

      const half = await client.callTool({
        name: "cgent_capture_news_url",
        arguments: { url: "https://huggingface.co/docs", tldr },
      });
      expect(half.isError).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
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

  it("falls back to Topic outlines when both /mcp/action-queue and /signals return 404 before redeploy", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "Not found" }, 404))
      .mockResolvedValueOnce(jsonResponse({ error: "Roadmap not found" }, 404))
      .mockResolvedValueOnce(
        jsonResponse({
          roadmap: {
            id: "t-ai",
            slug: "ai-agent",
            title: "Ai Agent",
            description: null,
            isLocked: false,
          },
          sections: [],
          items: [
            {
              id: "l-1",
              slug: "react-loop",
              title: "ReAct Loop",
              description: "",
              section: null,
              order: 1,
              hasContent: true,
              status: "learning",
            },
            {
              id: "l-2",
              slug: "evals",
              title: "Agent Evals",
              description: "",
              section: null,
              order: 2,
              hasContent: true,
              status: "target",
            },
          ],
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const res = await client.callTool({
        name: "cgent_get_action_queue",
        arguments: { scope: "all", topicSlug: "ai-agent" },
      });
      const data = parseFirstText(res);
      expect(data.degraded_signals_only).toBe(true);
      expect(data.stale_learning[0].lesson_slug).toBe("react-loop");
      expect(data.next_targets[0].lesson_slug).toBe("evals");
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

  it("manages Topics (create/rename) and enforces confirmDelete=true on Topic & Lesson deletion", async () => {
    const lessonUuid = "01a2090f-e9e2-7202-856d-614ee2dd61de";
    const fetchMock = vi
      .fn()
      // 1. createTopic POST /api/v1/roadmaps
      .mockResolvedValueOnce(
        jsonResponse(
          {
            roadmap: {
              id: "t-1",
              slug: "agent-tools",
              title: "Agent Tools",
              description: null,
            },
          },
          201
        )
      )
      // 2. updateTopic PATCH /api/v1/roadmaps/agent-skills
      .mockResolvedValueOnce(
        jsonResponse({
          roadmap: {
            id: "t-2",
            slug: "agent-skills",
            title: "Agent Tools (Skills/Plugins)",
            description: null,
            isLocked: false,
          },
        })
      )
      // 3. deleteTopic DELETE /api/v1/roadmaps/abc
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          deletedSlug: "abc",
          deletedTitle: "ABC",
        })
      )
      // 4. deleteLesson batch: 1st target is UUID (direct DELETE), 2nd target is slug (405 fallback -> outline -> DELETE)
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(jsonResponse({ error: "Method Not Allowed" }, 405))
      .mockResolvedValueOnce(
        jsonResponse({
          roadmap: {
            id: "t-fe",
            slug: "frontend",
            title: "Frontend",
            description: null,
            isLocked: false,
          },
          sections: ["sss"],
          items: [
            {
              id: "01a2187e-f81d-7d82-b85a-13ea4ce739e8",
              slug: "sssss",
              title: "sssss",
              description: "",
              section: "sss",
              order: 1,
              hasContent: true,
            },
          ],
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }));

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const createdTopic = parseFirstText(
        await client.callTool({
          name: "cgent_save_topic",
          arguments: { title: "Agent Tools" },
        })
      );
      expect(createdTopic).toMatchObject({
        action: "created",
        href: "/agent-tools",
      });

      const renamedTopic = parseFirstText(
        await client.callTool({
          name: "cgent_save_topic",
          arguments: {
            topicSlug: "agent-skills",
            title: "Agent Tools (Skills/Plugins)",
          },
        })
      );
      expect(renamedTopic).toMatchObject({
        action: "updated",
        topic: { title: "Agent Tools (Skills/Plugins)" },
      });

      const unconfirmedTopicDel = await client.callTool({
        name: "cgent_delete_topic",
        arguments: { topicSlug: "abc" },
      });
      expect((unconfirmedTopicDel as { isError?: boolean }).isError).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      const confirmedTopicDel = parseFirstText(
        await client.callTool({
          name: "cgent_delete_topic",
          arguments: { topicSlug: "abc", confirmDelete: true },
        })
      );
      expect(confirmedTopicDel).toMatchObject({
        action: "deleted",
        deletedSlug: "abc",
      });

      const unconfirmedLessonDel = await client.callTool({
        name: "cgent_delete_lesson",
        arguments: { lessonIds: [lessonUuid, "sssss"] },
      });
      expect((unconfirmedLessonDel as { isError?: boolean }).isError).toBe(
        true
      );
      expect(fetchMock).toHaveBeenCalledTimes(3);

      const confirmedLessonDel = parseFirstText(
        await client.callTool({
          name: "cgent_delete_lesson",
          arguments: {
            lessonIds: [lessonUuid, "sssss"],
            topicSlug: "frontend",
            confirmDelete: true,
          },
        })
      );
      expect(confirmedLessonDel).toMatchObject({
        action: "deleted",
        deletedCount: 2,
        deletedLessonIds: [lessonUuid, "01a2187e-f81d-7d82-b85a-13ea4ce739e8"],
      });
    } finally {
      await close();
    }
  });

  it("aligns Owner Memory kinds/limits, FSRS markReviewed, targetSectionH2 merge, and News personalNote PATCH fallback", async () => {
    const fetchMock = vi
      .fn()
      // 1. cgent_save_owner_memory: maps legacy "note" -> "learning_note" & forwards replacesMemoryId
      .mockResolvedValueOnce(
        jsonResponse(
          {
            memory: {
              id: "mem-2",
              kind: "learning_note",
              scopeTopicSlug: "ai-agent",
              content: "Luôn khóa confirmDelete=true cho tool xoá MCP",
              source: "explicit",
              status: "active",
              updatedAt: "2026-12-07T00:00:00Z",
            },
          },
          201
        )
      )
      // 2. cgent_update_lesson_status with FSRS reviewOutcome="good"
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "l-fsrs",
            slug: "react-loop",
            title: "ReAct Loop",
            description: "",
            section: null,
            order: 1,
            content: null,
            status: "learning",
            statusUpdatedAt: null,
            reviewIntervalDays: 3,
            nextReviewAt: "2026-12-07T00:00:00Z",
            easeScore: 2.5,
            roadmapSlug: "ai-agent",
            roadmapTitle: "Ai Agent",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-06T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "l-fsrs",
            slug: "react-loop",
            status: "learning",
            reviewIntervalDays: 7,
            nextReviewAt: "2026-12-14T00:00:00Z",
          },
        })
      )
      // 3. cgent_save_lesson with targetSectionH2
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "l-merge",
            slug: "react-loop",
            title: "ReAct Loop",
            description: "",
            section: "Kiến trúc",
            order: 1,
            content: `<h2>Cơ chế hoạt động</h2><p>Gốc.<span data-provenance-ref="${PROV_UUID}"></span></p><h2>Lưu ý</h2><p>Tránh vòng lặp vô hạn.</p>`,
            status: "learning",
            statusUpdatedAt: null,
            reviewIntervalDays: null,
            nextReviewAt: null,
            easeScore: null,
            roadmapSlug: "ai-agent",
            roadmapTitle: "Ai Agent",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-06T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ item: { id: "l-merge" } }))
      // 4. cgent_capture_news_url: pre-deploy server returns item without personalNote -> triggers PATCH /api/news/news-99
      .mockResolvedValueOnce(
        jsonResponse(
          {
            status: "queued",
            item: { id: "news-99", personalNote: null },
            jobId: "job-99",
          },
          202
        )
      )
      .mockResolvedValueOnce(
        jsonResponse({
          item: { id: "news-99", personalNote: "Xem mục breaking change" },
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      // Reject > 300 chars locally before hitting Gateway
      const tooLongMem = await client.callTool({
        name: "cgent_save_owner_memory",
        arguments: {
          kind: "preference",
          content: "x".repeat(301),
        },
      });
      expect((tooLongMem as { isError?: boolean }).isError).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();

      // Reject invalid scopeTopicSlug locally
      const badScopeMem = await client.callTool({
        name: "cgent_save_owner_memory",
        arguments: {
          kind: "preference",
          content: "Quy ước hợp lệ",
          scopeTopicSlug: "Invalid Slug!",
        },
      });
      expect((badScopeMem as { isError?: boolean }).isError).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();

      // Valid memory maps "note" -> "learning_note"
      const savedMem = parseFirstText(
        await client.callTool({
          name: "cgent_save_owner_memory",
          arguments: {
            kind: "note",
            scopeTopicSlug: "AI-Agent",
            replacesMemoryId: "mem-old",
            content: "Luôn khóa confirmDelete=true cho tool xoá MCP",
          },
        })
      );
      expect(savedMem.memory.kind).toBe("learning_note");
      const memBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      expect(memBody).toMatchObject({
        kind: "learning_note",
        scopeTopicSlug: "ai-agent",
        replacesMemoryId: "mem-old",
      });

      // FSRS review update without changing status
      const fsrsRes = parseFirstText(
        await client.callTool({
          name: "cgent_update_lesson_status",
          arguments: {
            lessonId: "react-loop",
            reviewOutcome: "good",
          },
        })
      );
      expect(fsrsRes).toMatchObject({
        lessonId: "l-fsrs",
        reviewIntervalDays: 7,
        nextReviewAt: "2026-12-14T00:00:00Z",
      });
      const fsrsPatch = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
      expect(fsrsPatch).toEqual({ markReviewed: true, reviewOutcome: "good" });

      // targetSectionH2 merge
      const mergedRes = parseFirstText(
        await client.callTool({
          name: "cgent_save_lesson",
          arguments: {
            topicSlug: "ai-agent",
            title: "ReAct Loop",
            lessonId: "react-loop",
            targetSectionH2: "Cơ chế hoạt động",
            contentMarkdown: "Bổ sung bước kiểm tra tool output.",
          },
        })
      );
      expect(mergedRes).toMatchObject({
        action: "updated",
        writeMode: "merged_h2",
        preservedProvenanceMarkers: 1,
      });

      // News URL capture normalizes >5 tags & falls back to PATCH /api/news/news-99 for personalNote
      const newsRes = parseFirstText(
        await client.callTool({
          name: "cgent_capture_news_url",
          arguments: {
            url: "https://nextjs.org/blog/next-16",
            personalNote: "Xem mục breaking change",
            tags: ["NextJS", "Release", "t3", "t4", "t5", "t6-dropped"],
          },
        })
      );
      expect(newsRes).toEqual({
        status: "queued",
        itemId: "news-99",
        jobId: "job-99",
        personalNoteSaved: true,
      });
      const ingestBody = JSON.parse(String(fetchMock.mock.calls[5][1]?.body));
      expect(ingestBody).toMatchObject({
        url: "https://nextjs.org/blog/next-16",
        personalNote: "Xem mục breaking change",
        saveImmediately: true,
        tags: ["nextjs", "release", "t3", "t4", "t5"],
      });
      expect(fetchMock.mock.calls[6][0]).toBe(
        "https://cgent.example.com/api/news/news-99"
      );
    } finally {
      await close();
    }
  });

  it("advertises 3 workflow prompts and fetches staged news & R2 rawText via cgent_list_news", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              id: "news-staged-1",
              title: "Next.js 16 Cache Components",
              sourceUrl: "https://nextjs.org/blog/cache",
              canonicalUrl: "https://nextjs.org/blog/cache",
              domain: "nextjs.org",
              platform: "article",
              origin: "share",
              ingestStatus: "ready",
              reviewStatus: "published",
              readState: "unread",
              isSaved: true,
              tldr: "Cache Components",
              tags: ["nextjs"],
              personalNote: "Chú ý use cache",
              compactSummary: null,
              summaryMeta: {
                ideStage: {
                  stagedAt: "2026-12-13T10:00:00Z",
                  targetTopicSlug: "nextjs",
                },
              },
              linkedLessons: [],
              publishedAt: null,
              createdAt: "2026-12-13T09:00:00Z",
              updatedAt: "2026-12-13T10:00:00Z",
            },
          ],
          counts: { staged: 1 },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "news-staged-1",
            title: "Next.js 16 Cache Components",
            sourceUrl: "https://nextjs.org/blog/cache",
            canonicalUrl: "https://nextjs.org/blog/cache",
            domain: "nextjs.org",
            platform: "article",
            origin: "share",
            ingestStatus: "ready",
            reviewStatus: "published",
            readState: "unread",
            isSaved: true,
            tldr: "Cache Components",
            author: null,
            takeaways: ["use cache directive"],
            summaryMeta: {
              ideStage: { stagedAt: "2026-12-13T10:00:00Z", targetTopicSlug: "nextjs" },
            },
            tags: ["nextjs"],
            personalNote: "Chú ý use cache",
            compactSummary: null,
            extractionMethod: "article",
            extractionError: null,
            archivedAt: null,
            linkedLessons: [],
            publishedAt: null,
            createdAt: "2026-12-13T09:00:00Z",
            updatedAt: "2026-12-13T10:00:00Z",
          },
          rawText: "Full R2 article body with code examples.",
          rawTextTruncated: false,
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const { prompts } = await client.listPrompts();
      expect(prompts.map((p) => p.name)).toEqual([
        "cgent-process-news",
        "cgent-distill-saved",
        "cgent-resolve-contradictions",
        "cgent-fill-radar-gaps",
      ]);

      const promptResult = await client.getPrompt({
        name: "cgent-distill-saved",
        arguments: { topicSlug: "nextjs", limit: "5" },
      });
      const promptText = (promptResult.messages[0]?.content as { text?: string })?.text ?? "";
      expect(promptText).toContain('view: "staged"');
      expect(promptText).toContain("includeRawText: true");
      expect(promptText).toContain("nextjs");

      const stagedFeed = parseFirstText(
        await client.callTool({
          name: "cgent_list_news",
          arguments: { view: "staged", limit: 5 },
        })
      );
      expect(stagedFeed.items[0].ideStage?.targetTopicSlug).toBe("nextjs");
      expect(String(fetchMock.mock.calls[0][0])).toContain("view=staged");

      const rawDetail = parseFirstText(
        await client.callTool({
          name: "cgent_list_news",
          arguments: { newsItemId: "news-staged-1", includeRawText: true, maxRawChars: 8000 },
        })
      );
      expect(rawDetail.item.rawText).toBe("Full R2 article body with code examples.");
      expect(rawDetail.item.rawTextTruncated).toBe(false);
      expect(String(fetchMock.mock.calls[1][0])).toContain("includeRawText=true");
      expect(String(fetchMock.mock.calls[1][0])).toContain("maxRawChars=8000");
    } finally {
      await close();
    }
  });

  it("resolves a Publication link to the original item and rejects anything else", async () => {
    const token = "Ip2J0Zdf9gGEEEImbvzCZdivzs70R29i";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ type: "news_item", id: "news-1" }))
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "news-1",
            title: "Tin",
            updatedAt: "2026-12-22T00:00:00.000Z",
            publicationToken: token,
          },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ type: "lesson", id: "l-1" }))
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "l-1",
            slug: "cache",
            title: "Cache",
            content: "<p>Nội dung</p>",
            roadmapSlug: "nextjs",
            updatedAt: "2026-12-21T00:00:00.000Z",
          },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ provenances: [], orphans: [], relations: [] }))
      .mockResolvedValueOnce(jsonResponse({ error: "Publication not found or revoked" }, 404));
    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const call = (link: string) =>
        client.callTool({ name: "cgent_read_publication", arguments: { link } });

      const news = parseFirstText(await call(`https://cgent.example.com/p/${token}?utm=1`));
      expect(news.targetType).toBe("news_item");
      expect(news.targetId).toBe("news-1");
      expect(news.updatedAt).toBe("2026-12-22T00:00:00.000Z");
      expect(JSON.stringify(news)).not.toContain(token);
      expect(String(fetchMock.mock.calls[0][0])).toContain(`/api/v1/publications/${token}`);

      const lesson = parseFirstText(await call(`/p/${token}.md`));
      expect(lesson.targetType).toBe("lesson");
      expect(lesson.lesson.markdown).toBe("Nội dung");
      expect(lesson.updatedAt).toBe("2026-12-21T00:00:00.000Z");

      expect((await call(token)).isError).toBe(true);

      fetchMock.mockResolvedValueOnce(
        jsonResponse({
          type: "topic",
          id: "t-1",
          title: "Topic",
          description: null,
          topicTitle: null,
          lessons: [{ id: "l-1", slug: "bai-1", title: "Bài 1", section: null }],
        })
      );
      const topic = parseFirstText(await call(`https://cgent.example.com/p/${token}`));
      expect(topic.targetType).toBe("topic");
      expect(topic.lessons).toHaveLength(1);

      fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Publication not found or revoked" }, 404));
      await call(`https://cgent.example.com/p/${token}/l/bai-1.md`);
      expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain(`/api/v1/publications/${token}?lesson=bai-1`);

      const callsBefore = fetchMock.mock.calls.length;
      expect((await call("https://example.com/blog/post")).isError).toBe(true);
      expect(fetchMock.mock.calls.length).toBe(callsBefore);
    } finally {
      await close();
    }
  });

  it("forwards includeEditorialHealth=true on cgent_list_topics (KH-4)", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        roadmap: {
          id: "t-1",
          slug: "ai-architecture",
          title: "AI Architecture",
          description: null,
          isLocked: false,
        },
        sections: ["Core"],
        items: [
          {
            id: "l-1",
            slug: "hybrid-rag",
            title: "Hybrid RAG",
            description: "",
            section: "Core",
            order: 1,
            hasContent: true,
            editorialHealth: {
              wordCount: 420,
              h2Count: 3,
              oversizedParagraphs: 0,
              provenanceCount: 2,
              orphanProvenanceCount: 0,
              activeContradictions: 0,
              daysSinceUpdated: 4,
            },
          },
        ],
      })
    );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const outline = parseFirstText(
        await client.callTool({
          name: "cgent_list_topics",
          arguments: { topicSlug: "ai-architecture", includeEditorialHealth: true },
        })
      );
      expect(outline.items[0].editorialHealth).toMatchObject({
        wordCount: 420,
        h2Count: 3,
      });
      const calledUrl = String(fetchMock.mock.calls[0][0]);
      expect(calledUrl).toContain("mode=outline");
      expect(calledUrl).toContain("includeEditorialHealth=true");
    } finally {
      await close();
    }
  });

  it("wires cgent_get_owner_memories touch/includeExpired/receiptPolicy and cgent_save_owner_memory ttl", async () => {
    const fetchMock = vi
      .fn()
      // 1. active read without q -> sends touch=1
      .mockResolvedValueOnce(
        jsonResponse({
          memories: [
            {
              id: "m-1",
              kind: "preference",
              scopeTopicSlug: null,
              content: "Ưu tiên proxy.ts thay middleware.ts",
              source: "explicit",
              status: "active",
              useCount: 1,
              lastUsedAt: "2026-12-14T03:00:00Z",
              updatedAt: "2026-12-14T03:00:00Z",
            },
          ],
        })
      )
      // 2. read with q -> omits touch=1 by default
      .mockResolvedValueOnce(jsonResponse({ memories: [] }))
      // 3. save with ttl="1h"
      .mockResolvedValueOnce(
        jsonResponse(
          {
            memory: {
              id: "m-2",
              kind: "goal",
              scopeTopicSlug: "nextjs",
              content: "Kiểm tra nhanh mobile UX",
              source: "explicit",
              status: "active",
              validTo: "2026-12-14T04:00:00Z",
              updatedAt: "2026-12-14T03:00:00Z",
            },
          },
          201
        )
      )
      // 4. update existing memory with ttl="none"
      .mockResolvedValueOnce(
        jsonResponse({
          memory: {
            id: "m-2",
            kind: "goal",
            scopeTopicSlug: "nextjs",
            content: "Kiểm tra nhanh mobile UX",
            source: "explicit",
            status: "active",
            validTo: null,
            updatedAt: "2026-12-14T03:05:00Z",
          },
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const pullRes = parseFirstText(
        await client.callTool({
          name: "cgent_get_owner_memories",
          arguments: { status: "active" },
        })
      );
      expect(pullRes.count).toBe(1);
      expect(pullRes.receiptPolicy).toContain("CGent Memory");
      expect(String(fetchMock.mock.calls[0][0])).toContain("touch=1");
      expect(String(fetchMock.mock.calls[0][0])).not.toContain("includeExpired=1");

      const searchRes = parseFirstText(
        await client.callTool({
          name: "cgent_get_owner_memories",
          arguments: { status: "active", q: "proxy", includeExpired: true },
        })
      );
      expect(searchRes.count).toBe(0);
      const secondUrl = String(fetchMock.mock.calls[1][0]);
      expect(secondUrl).not.toContain("touch=1");
      expect(secondUrl).toContain("includeExpired=1");

      const createdRes = parseFirstText(
        await client.callTool({
          name: "cgent_save_owner_memory",
          arguments: {
            kind: "goal",
            scopeTopicSlug: "nextjs",
            content: "Kiểm tra nhanh mobile UX",
            ttl: "1h",
          },
        })
      );
      expect(createdRes.memory.validTo).toBe("2026-12-14T04:00:00Z");
      expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toMatchObject({
        ttl: "1h",
      });

      const updatedRes = parseFirstText(
        await client.callTool({
          name: "cgent_save_owner_memory",
          arguments: {
            memoryId: "m-2",
            ttl: "none",
          },
        })
      );
      expect(updatedRes.action).toBe("updated");
      expect(JSON.parse(String(fetchMock.mock.calls[3][1]?.body))).toMatchObject({
        ttl: "none",
      });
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
      expect(tools).toHaveLength(24);
    } finally {
      await client.close();
    }
  });
});
