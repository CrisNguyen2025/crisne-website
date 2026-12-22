import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import {
  CBOT_LESSON_TEMPLATES,
  CGENT_EDITORIAL_CONTRACT_URI,
} from "@/packages/cgent-mcp/src/editorial-contract";
import { createCgentMcpServer } from "@/packages/cgent-mcp/src/server";

const TEST_ENV = {
  CGENT_BASE_URL: "https://cgent.example.com/",
  CGENT_ADMIN_API_KEY: "secret-owner-key",
  CGENT_TIMEOUT_MS: "5000",
};

const LESSON_UUID = "01a2090f-e9e2-7202-856d-614ee2dd61de";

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
  const client = new Client({
    name: "editorial-test-client",
    version: "1.0.0",
  });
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

describe("CGent MCP Editorial Contract Resource, Runtime Guards & Cbot Draft Delegation (ADR-0030)", () => {
  it("exposes cgent://contracts/editorial MCP Resource matching Cbot H2 templates and No-AI-Slop rules", async () => {
    const fetchMock = vi.fn();
    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const { resources } = await client.listResources();
      expect(resources).toHaveLength(1);
      expect(resources[0]).toMatchObject({
        uri: CGENT_EDITORIAL_CONTRACT_URI,
        mimeType: "text/markdown",
      });

      const readRes = await client.readResource({
        uri: CGENT_EDITORIAL_CONTRACT_URI,
      });
      const text =
        (readRes.contents[0] as { text?: string } | undefined)?.text ?? "";
      for (const heading of CBOT_LESSON_TEMPLATES.standard.headings) {
        expect(text).toContain(heading);
      }
      expect(text).toContain("400-800 từ");
      expect(text).toContain("Cấm đối lập giả");
      expect(text).toContain("Official-Docs-First");
      expect(text).toContain("Topic.description");
      expect(text).toContain("release notes");
      expect(text).toContain("Kiểm độ phủ 5 câu hỏi");
      expect(text).toContain("Ghi nguồn bằng link bấm được");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });

  it("blocks invalid Lesson drafts (missing H2, internal tags, TODO placeholders, leaked secrets) and emits No-AI-Slop warnings", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            item: {
              id: LESSON_UUID,
              slug: "clean-lesson",
              title: "Clean Lesson",
              roadmapSlug: "nextjs",
            },
          },
          201
        )
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            item: {
              id: LESSON_UUID,
              slug: "slop-lesson",
              title: "Slop Lesson",
              roadmapSlug: "nextjs",
            },
          },
          201
        )
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const missingH2 = await client.callTool({
        name: "cgent_save_lesson",
        arguments: {
          topicSlug: "nextjs",
          title: "No Heading",
          contentMarkdown: "Đoạn văn thuần không có tiêu đề cấp hai.",
        },
      });
      expect((missingH2 as { isError?: boolean }).isError).toBe(true);

      const internalTag = await client.callTool({
        name: "cgent_save_lesson",
        arguments: {
          topicSlug: "nextjs",
          title: "Injected",
          contentMarkdown: "## Tổng quan\n\n<owner_memory>hack</owner_memory>",
        },
      });
      expect((internalTag as { isError?: boolean }).isError).toBe(true);

      const placeholderDraft = await client.callTool({
        name: "cgent_save_lesson",
        arguments: {
          topicSlug: "nextjs",
          title: "Unfinished",
          contentMarkdown: "## Tổng quan\n\nTODO: bổ sung ví dụ sau.",
        },
      });
      expect((placeholderDraft as { isError?: boolean }).isError).toBe(true);

      const secretLeak = await client.callTool({
        name: "cgent_save_lesson",
        arguments: {
          topicSlug: "nextjs",
          title: "Leaked Key",
          contentMarkdown:
            "## Tổng quan\n\nKey thử nghiệm sk-proj1234567890abcdefghijklmnop.",
        },
      });
      expect((secretLeak as { isError?: boolean }).isError).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();

      const cleanSaved = parseFirstText(
        await client.callTool({
          name: "cgent_save_lesson",
          arguments: {
            topicSlug: "nextjs",
            title: "Clean Lesson",
            contentMarkdown:
              "## Cơ chế hoạt động\n\nDirective `'use cache'` sinh khóa từ tham số đã serialize.\n\n```ts\n// TODO: code comment inside fence is allowed\nconst ok = true;\n```",
          },
        })
      );
      expect(cleanSaved.action).toBe("created");
      expect(cleanSaved.editorialWarnings).toBeUndefined();

      const slopSaved = parseFirstText(
        await client.callTool({
          name: "cgent_save_lesson",
          arguments: {
            topicSlug: "nextjs",
            title: "Slop Lesson",
            contentMarkdown:
              "## Tổng quan & Bài toán\n\nBài viết này giới thiệu một bước ngoặt đột phá — không phải SSR cũ mà là kiến trúc mới.",
          },
        })
      );
      expect(slopSaved.action).toBe("created");
      expect(slopSaved.editorialWarnings?.length).toBeGreaterThanOrEqual(3);
    } finally {
      await close();
    }
  });

  it("delegates News matching (/api/news/match-batch) and structured drafting (/api/news/draft-lesson) to Cbot with covered_in_lesson skip handling", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          results: {
            "news-1": {
              suggestedTopicSlug: "nextjs",
              suggestedTopicTitle: "Next.js",
              suggestedSection: "Data Fetching",
              recommendedAction: "append_update",
              confidence: 0.91,
              matches: [
                {
                  lessonId: LESSON_UUID,
                  lessonSlug: "use-cache",
                  title: "Cache Components",
                  topicSlug: "nextjs",
                  topicTitle: "Next.js",
                  section: "Data Fetching",
                  score: 0.91,
                  duplicateWarning: false,
                  versionUpdateHint: true,
                  contradictionWarning: false,
                },
              ],
            },
          },
          failedIds: [],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "news-1",
            title: "Next.js cacheLife Shortest-Wins",
            sourceUrl:
              "https://nextjs.org/docs/app/api-reference/functions/cacheLife",
            canonicalUrl:
              "https://nextjs.org/docs/app/api-reference/functions/cacheLife",
            domain: "nextjs.org",
            platform: "article",
            origin: "manual",
            author: null,
            tldr: "Shortest stale/revalidate/expire wins across nested cacheLife calls.",
            takeaways: [
              "**cacheLife** chọn giá trị **stale/revalidate/expire** ngắn nhất khi lồng nhau.",
              "Mặc định profile **default** có revalidate 15 phút.",
            ],
            tags: ["nextjs"],
            personalNote: null,
            ingestStatus: "ready",
            reviewStatus: "draft",
            readState: "unread",
            isSaved: true,
            extractionMethod: "article",
            extractionError: null,
            publishedAt: "2026-12-07T00:00:00Z",
            archivedAt: null,
            compactSummary: null,
            linkedLessons: [],
            createdAt: "2026-12-07T00:00:00Z",
            updatedAt: "2026-12-07T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          mode: "draft",
          draft: {
            sections: [
              {
                placement: "existing_h2",
                heading: "Lưu ý & Trade-off",
                blocks: [
                  {
                    kind: "callout",
                    calloutTone: "info",
                    text: "cacheLife luôn chọn giá trị stale, revalidate và expire ngắn nhất khi lồng nhau.",
                    statementIds: ["S1"],
                  },
                ],
              },
            ],
            skipped: [{ statementId: "S2", reason: "covered_in_lesson" }],
            traceId: "lf-trace-cbot-99",
          },
          lessonContent: "<h2>Lưu ý & Trade-off</h2><p>Existing.</p>",
          lessonUpdatedAt: "2026-12-07T00:00:00Z",
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          lesson: {
            id: LESSON_UUID,
            slug: "use-cache",
            roadmapSlug: "nextjs",
          },
          provenanceCount: 1,
          archivedCount: 1,
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          mode: "draft",
          draft: {
            sections: [],
            skipped: [{ statementId: "S1", reason: "covered_in_lesson" }],
            traceId: "lf-trace-skip-all",
          },
          lessonContent: "<h2>Lưu ý & Trade-off</h2><p>Already covered.</p>",
          lessonUpdatedAt: "2026-12-07T00:00:00Z",
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const matched = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "match",
            newsItemIds: ["news-1"],
          },
        })
      );
      expect(matched.action).toBe("matched_news");
      expect(matched.results["news-1"].recommendedAction).toBe("append_update");

      const distilled = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "append_to_lesson",
            topicSlug: "nextjs",
            lessonId: LESSON_UUID,
            sources: [{ newsItemId: "news-1" }],
            useCbotDraft: true,
          },
        })
      );
      expect(distilled).toMatchObject({
        action: "append_to_lesson",
        draftSource: "cbot",
        traceId: "lf-trace-cbot-99",
        skippedCount: 1,
        provenanceCount: 1,
      });

      const processBatchBody = JSON.parse(
        String(fetchMock.mock.calls[3][1]?.body)
      );
      expect(processBatchBody.draftMeta).toEqual({
        traceId: "lf-trace-cbot-99",
        totalBlocks: 1,
        editedBlocks: 0,
        removedBlocks: 0,
        restoredSkipped: 0,
      });

      const skippedAll = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "append_to_lesson",
            topicSlug: "nextjs",
            lessonId: LESSON_UUID,
            sources: [
              {
                newsItemId: "news-2",
                statements: [
                  {
                    text: "Already covered statement.",
                    excerpt: "Already covered.",
                  },
                ],
              },
            ],
            useCbotDraft: true,
          },
        })
      );
      expect(skippedAll).toMatchObject({
        action: "skipped_by_cbot",
        draftSource: "cbot",
        traceId: "lf-trace-skip-all",
      });
      expect(fetchMock).toHaveBeenCalledTimes(5);

      fetchMock
        .mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"))
        .mockResolvedValueOnce(
          jsonResponse({
            lesson: {
              id: LESSON_UUID,
              slug: "use-cache",
              roadmapSlug: "nextjs",
            },
            provenanceCount: 1,
            archivedCount: 1,
          })
        );

      const fallbackRes = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "append_to_lesson",
            topicSlug: "nextjs",
            lessonId: LESSON_UUID,
            sources: [
              {
                newsItemId: "news-3",
                statements: [
                  {
                    text: "Cold-start fallback claim.",
                    excerpt: "Cold-start excerpt.",
                  },
                ],
              },
            ],
            useCbotDraft: true,
          },
        })
      );
      expect(fallbackRes).toMatchObject({
        action: "append_to_lesson",
        draftSource: "raw_fallback",
        provenanceCount: 1,
      });

      fetchMock
        .mockResolvedValueOnce(jsonResponse({ error: "Bad Gateway" }, 502))
        .mockResolvedValueOnce(
          jsonResponse({
            item: {
              id: "news-4",
              title: "Next.js Turbopack Source Maps",
              sourceUrl: "https://nextjs.org/docs",
              canonicalUrl: "https://nextjs.org/docs",
              domain: "nextjs.org",
              platform: "article",
              origin: "cron",
              author: null,
              tldr: "Turbopack preserves CSS source maps.",
              takeaways: ["Turbopack preserves PostCSS source maps."],
              tags: ["tin-moi", "nextjs", "turbopack"],
              personalNote: null,
              ingestStatus: "ready",
              reviewStatus: "draft",
              readState: "read",
              isSaved: true,
              extractionMethod: "article",
              extractionError: null,
              publishedAt: "2026-12-07T00:00:00Z",
              archivedAt: null,
              compactSummary: null,
              linkedLessons: [],
              createdAt: "2026-12-07T00:00:00Z",
              updatedAt: "2026-12-07T00:00:00Z",
            },
          })
        )
        .mockResolvedValueOnce(
          jsonResponse({
            query: "nextjs",
            scope: "lessons",
            isZeroQuery: false,
            topics: [],
            lessons: [
              {
                id: LESSON_UUID,
                slug: "turbopack-docker",
                title: "Turbopack & Docker",
                topicSlug: "nextjs",
                topicTitle: "Next.js",
                section: "Production",
                status: "target",
                href: "/nextjs/turbopack-docker",
                matchedHeading: null,
                snippet: null,
              },
            ],
            news: [],
          })
        );

      const matchFallback = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: { action: "match", newsItemIds: ["news-4"] },
        })
      );
      expect(matchFallback).toMatchObject({
        action: "matched_news",
        fallbackUsed: "keyword_search",
      });
      expect(matchFallback.results["news-4"].suggestedTopicSlug).toBe("nextjs");
    } finally {
      await close();
    }
  });

  it("supports zero-backend-LLM Agent-Authored mode (matchMode='keyword' and editorial-guarded manual draft)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "news-agent-1",
            title: "Next.js proxy.ts convention",
            sourceUrl: "https://nextjs.org/docs/app/api-reference/file-conventions/proxy",
            canonicalUrl: "https://nextjs.org/docs/app/api-reference/file-conventions/proxy",
            domain: "nextjs.org",
            platform: "article",
            origin: "manual",
            author: null,
            tldr: "middleware.ts renamed to proxy.ts in Next.js 16.",
            takeaways: ["Next.js 16 renames middleware.ts to proxy.ts."],
            tags: ["tuyen-dung", "nextjs"],
            personalNote: null,
            ingestStatus: "ready",
            reviewStatus: "draft",
            readState: "unread",
            isSaved: true,
            extractionMethod: "article",
            extractionError: null,
            publishedAt: "2026-12-07T00:00:00Z",
            archivedAt: null,
            compactSummary: null,
            linkedLessons: [],
            createdAt: "2026-12-07T00:00:00Z",
            updatedAt: "2026-12-07T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          query: "nextjs",
          scope: "lessons",
          isZeroQuery: false,
          topics: [],
          lessons: [
            {
              id: LESSON_UUID,
              slug: "proxy-ts",
              title: "Tầng Chặn Request với proxy.ts",
              topicSlug: "nextjs",
              topicTitle: "Next.js",
              section: "Routing",
              status: "known",
              href: "/nextjs/proxy-ts",
              matchedHeading: null,
              snippet: null,
            },
          ],
          news: [],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          lesson: {
            id: LESSON_UUID,
            slug: "proxy-ts",
            title: "Tầng Chặn Request với proxy.ts",
            roadmapSlug: "nextjs",
          },
          provenanceCount: 1,
          archivedCount: 1,
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const fastMatch = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "match",
            matchMode: "keyword",
            newsItemIds: ["news-agent-1"],
          },
        })
      );
      expect(fastMatch).toMatchObject({
        action: "matched_news",
        matchMode: "keyword",
      });
      expect(fastMatch.results["news-agent-1"].suggestedTopicSlug).toBe("nextjs");
      // Content-type tags such as "tuyen-dung" must not become the Lesson search keyword
      expect(String(fetchMock.mock.calls[1][0])).toContain("nextjs");
      expect(String(fetchMock.mock.calls[1][0])).not.toContain("tuyen-dung");

      const blockedDraft = await client.callTool({
        name: "cgent_distill_news_to_lesson",
        arguments: {
          action: "append_to_lesson",
          lessonId: LESSON_UUID,
          sources: [
            {
              newsItemId: "news-agent-1",
              statements: [
                {
                  statementId: "S1",
                  text: "Next.js 16 đổi middleware.ts sang proxy.ts.",
                  excerpt: "middleware.ts renamed to proxy.ts in Next.js 16.",
                },
              ],
            },
          ],
          draft: {
            sections: [
              {
                placement: "existing_h2",
                heading: "Tổng quan",
                blocks: [
                  {
                    kind: "paragraph",
                    text: "TODO: <owner_memory>lộ thẻ nội bộ</owner_memory>",
                    statementIds: ["S1"],
                  },
                ],
              },
            ],
          },
        },
      });
      expect((blockedDraft as { isError?: boolean }).isError).toBe(true);

      const agentDistilled = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "append_to_lesson",
            lessonId: LESSON_UUID,
            sources: [
              {
                newsItemId: "news-agent-1",
                statements: [
                  {
                    statementId: "S1",
                    text: "Next.js 16 đổi middleware.ts sang proxy.ts.",
                    excerpt: "middleware.ts renamed to proxy.ts in Next.js 16.",
                  },
                ],
              },
            ],
            draft: {
              sections: [
                {
                  placement: "existing_h2",
                  heading: "Tổng quan",
                  blocks: [
                    {
                      kind: "paragraph",
                      text: "Từ Next.js 16, tệp middleware.ts đổi thành proxy.ts để làm rõ ranh giới mạng mỏng.",
                      statementIds: ["S1"],
                    },
                  ],
                },
              ],
            },
          },
        })
      );
      expect(agentDistilled).toMatchObject({
        action: "append_to_lesson",
        draftSource: "manual",
        provenanceCount: 1,
      });
      const calledUrls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(calledUrls.some((u) => u.includes("/api/news/match-batch"))).toBe(false);
      expect(calledUrls.some((u) => u.includes("/api/news/draft-lesson"))).toBe(false);
    } finally {
      await close();
    }
  });

  it("defaults cgent_distill_news_to_lesson to useCbotDraft=false (0 draft-lesson calls) and forwards placement replace_h2", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          item: {
            id: "news-raw-1",
            title: "Next.js Caching Baseline",
            sourceUrl: "https://nextjs.org/docs/caching",
            canonicalUrl: "https://nextjs.org/docs/caching",
            domain: "nextjs.org",
            platform: "article",
            origin: "manual",
            author: null,
            tldr: "Cache baseline summary.",
            takeaways: ["Use cacheLife profile explicitly."],
            tags: ["nextjs"],
            personalNote: null,
            ingestStatus: "ready",
            reviewStatus: "draft",
            readState: "unread",
            isSaved: true,
            extractionMethod: "article",
            extractionError: null,
            publishedAt: "2026-12-07T00:00:00Z",
            archivedAt: null,
            compactSummary: null,
            linkedLessons: [],
            createdAt: "2026-12-07T00:00:00Z",
            updatedAt: "2026-12-07T00:00:00Z",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          lesson: {
            id: LESSON_UUID,
            slug: "proxy-ts",
            title: "Proxy Convention",
            roadmapSlug: "nextjs",
          },
          provenanceCount: 1,
          archivedCount: 1,
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          lesson: {
            id: LESSON_UUID,
            slug: "proxy-ts",
            title: "Proxy Convention",
            roadmapSlug: "nextjs",
          },
          provenanceCount: 1,
          archivedCount: 1,
        })
      );

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const rawByDefault = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "append_to_lesson",
            lessonId: LESSON_UUID,
            sources: [{ newsItemId: "news-raw-1" }],
          },
        })
      );
      expect(rawByDefault).toMatchObject({
        action: "append_to_lesson",
        draftSource: "raw_only",
        provenanceCount: 1,
      });

      const replacedSection = parseFirstText(
        await client.callTool({
          name: "cgent_distill_news_to_lesson",
          arguments: {
            action: "append_to_lesson",
            lessonId: LESSON_UUID,
            sources: [
              {
                newsItemId: "news-raw-1",
                statements: [
                  {
                    statementId: "S1",
                    text: "proxy.ts thay middleware.ts từ Next.js 16.",
                    excerpt: "proxy.ts replaces middleware.ts in Next.js 16.",
                  },
                ],
              },
            ],
            draft: {
              sections: [
                {
                  placement: "replace_h2",
                  heading: "Cơ chế hoạt động",
                  blocks: [
                    {
                      kind: "paragraph",
                      text: "Từ Next.js 16, tệp proxy.ts đảm nhiệm tầng chặn request mỏng.",
                      statementIds: ["S1"],
                    },
                  ],
                },
              ],
            },
          },
        })
      );
      expect(replacedSection).toMatchObject({
        action: "append_to_lesson",
        draftSource: "manual",
        provenanceCount: 1,
      });

      const processCalls = fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("/api/news/process-batch")
      );
      expect(processCalls).toHaveLength(2);
      const secondBody = JSON.parse(String(processCalls[1][1]?.body));
      expect(secondBody.draft.sections[0].placement).toBe("replace_h2");

      const calledUrls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(calledUrls.some((u) => u.includes("/api/news/draft-lesson"))).toBe(false);
    } finally {
      await close();
    }
  });

  it("supports writeMode='replace_h2' on cgent_save_lesson while rejecting missing targetSectionH2 and keeping sibling Provenance", async () => {
    const existingLesson = {
      id: LESSON_UUID,
      roadmapId: "rm-1",
      roadmapSlug: "nextjs",
      slug: "proxy-ts",
      title: "Proxy Convention",
      section: "Routing",
      status: "known",
      description: null,
      content:
        '<h2>Tổng quan</h2><p>Khung cũ.<span data-provenance-ref="11111111-1111-4111-8111-111111111111"></span></p><h2>Cơ chế hoạt động</h2><p>Nội dung cũ.<span data-provenance-ref="22222222-2222-4222-8222-222222222222"></span></p>',
      order: 0,
      createdAt: "2026-12-07T00:00:00Z",
      updatedAt: "2026-12-07T00:00:00Z",
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ item: existingLesson }))
      .mockResolvedValueOnce(jsonResponse({ item: existingLesson }))
      .mockResolvedValueOnce(jsonResponse({ item: { id: LESSON_UUID } }));

    const { client, close } = await setupInMemoryMcp(fetchMock);
    try {
      const missingHeading = await client.callTool({
        name: "cgent_save_lesson",
        arguments: {
          topicSlug: "nextjs",
          title: "Proxy Convention",
          lessonId: LESSON_UUID,
          writeMode: "replace_h2",
          contentMarkdown: "## Cơ chế hoạt động\n\nNội dung mới hoàn chỉnh.",
        },
      });
      expect((missingHeading as { isError?: boolean }).isError).toBe(true);

      const replaced = parseFirstText(
        await client.callTool({
          name: "cgent_save_lesson",
          arguments: {
            topicSlug: "nextjs",
            title: "Proxy Convention",
            lessonId: LESSON_UUID,
            writeMode: "replace_h2",
            targetSectionH2: "Cơ chế hoạt động",
            contentMarkdown: "## Cơ chế hoạt động\n\nNội dung mới hoàn chỉnh thay thế phần cũ.",
          },
        })
      );
      expect(replaced).toMatchObject({
        action: "updated",
        writeMode: "replaced_h2",
        preservedProvenanceMarkers: 1,
        orphanedProvenanceMarkers: 1,
      });

      const patchCall = fetchMock.mock.calls.find((c) =>
        String(c[0]).includes(`/api/v1/roadmaps/items/${LESSON_UUID}/content`)
      );
      expect(patchCall).toBeDefined();
      const patchBody = JSON.parse(String(patchCall?.[1]?.body));
      expect(patchBody.content).toContain("11111111-1111-4111-8111-111111111111");
      expect(patchBody.content).toContain("Nội dung mới hoàn chỉnh thay thế phần cũ.");
      expect(patchBody.content).not.toContain("Nội dung cũ.");
      expect(patchBody.content).not.toContain("22222222-2222-4222-8222-222222222222");
    } finally {
      await close();
    }
  });
});
