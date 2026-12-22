import { describe, expect, it } from "vitest";
import { NEWS_CONTENT_TYPE_TAGS } from "@/lib/news/content-type";
import { buildNewsSearchText } from "@/lib/news/dedupe";
import {
  CreateNewsSourceSchema,
  IngestRequestSchema,
  JobCompleteRequestSchema,
  MAX_TAKEAWAY_LENGTH,
  NewsContentTypeTagSchema,
  NewsSummaryOutputSchema,
  UpdateNewsItemSchema,
  UpdateNewsSourceSchema,
  mergeIdeStageIntoSummaryMeta,
  parseNewsSourceAutoDeepSummarize,
  parseNewsSourceCrawlSince,
  parseNewsSummaryMeta,
  serializeNewsSummaryMeta,
} from "@/lib/news/schemas";

describe("news Zod schemas", () => {
  it("validates a well-formed LLM summary JSON payload", () => {
    const parsed = NewsSummaryOutputSchema.safeParse({
      title: "Next.js 16 cập nhật Turbopack mặc định",
      tldr: "Next.js 16 bật Turbopack ổn định cho dev và cải thiện tốc độ build đáng kể.",
      takeaways: [
        "Turbopack ổn định cho cả dev và production build.",
        "Hỗ trợ React Compiler ổn định hơn.",
      ],
      tags: ["nextjs", "frontend"],
      language: "vi",
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts up to 20 takeaways and rejects more", () => {
    const points = Array.from({ length: 21 }, (_, index) => `Concept number ${index + 1}`);
    const base = {
      title: "Next.js 16.4 release notes",
      tldr: "Next.js 16.4 ships many independent improvements.",
      tags: ["nextjs"],
      language: "en",
    };
    expect(NewsSummaryOutputSchema.safeParse({ ...base, takeaways: points.slice(0, 20) }).success).toBe(
      true
    );
    expect(NewsSummaryOutputSchema.safeParse({ ...base, takeaways: points }).success).toBe(false);
  });

  it("rejects invalid or incomplete summary payloads", () => {
    expect(
      NewsSummaryOutputSchema.safeParse({
        title: "No",
        tldr: "Quá ngắn",
        takeaways: [],
        tags: [],
        language: "fr",
      }).success
    ).toBe(false);
  });

  it("validates JobCompleteRequestSchema variants", () => {
    expect(
      JobCompleteRequestSchema.safeParse({
        outcome: "ready",
        extractionMethod: "captions",
        summary: {
          title: "Giới thiệu Langfuse v5 OTEL SDK",
          tldr: "Langfuse v5 chuyển sang chuẩn OpenTelemetry giúp gom trace linh hoạt hơn.",
          takeaways: ["Dùng OpenTelemetry exporter chuẩn."],
          tags: ["langfuse", "observability"],
          language: "vi",
        },
        thumbnailUrl: "https://i.ytimg.com/vi/abc/hqdefault.jpg",
      }).success
    ).toBe(true);

    expect(
      JobCompleteRequestSchema.safeParse({
        outcome: "partial",
        extractionError: "TikTok blocked media download (403)",
      }).success
    ).toBe(true);

    expect(
      JobCompleteRequestSchema.safeParse({
        outcome: "ready",
        extractionMethod: "captions",
        summary: { title: "Bad" },
      }).success
    ).toBe(false);
  });

  it("applies default origin='manual' to IngestRequestSchema", () => {
    const parsed = IngestRequestSchema.parse({ url: "https://youtube.com/watch?v=abc123" });
    expect(parsed.origin).toBe("manual");
  });

  it("allows up to 320 chars per takeaway in both output and inline update schemas", () => {
    const point320 = "A".repeat(MAX_TAKEAWAY_LENGTH);
    const point321 = "A".repeat(MAX_TAKEAWAY_LENGTH + 1);
    expect(
      NewsSummaryOutputSchema.safeParse({
        title: "Release notes v3",
        tldr: "Cập nhật mới mở rộng giới hạn câu tóm tắt lên 320 ký tự.",
        takeaways: [point320],
        tags: ["nextjs"],
        language: "vi",
      }).success
    ).toBe(true);
    expect(
      NewsSummaryOutputSchema.safeParse({
        title: "Release notes v3",
        tldr: "Cập nhật mới mở rộng giới hạn câu tóm tắt lên 320 ký tự.",
        takeaways: [point321],
        tags: ["nextjs"],
        language: "vi",
      }).success
    ).toBe(false);
    expect(UpdateNewsItemSchema.safeParse({ takeaways: [point320] }).success).toBe(true);
    expect(UpdateNewsItemSchema.safeParse({ takeaways: [point321] }).success).toBe(false);
  });

  it("serializes/parses summaryMeta and includes whyItMatters and caveats in buildNewsSearchText", () => {
    const json = serializeNewsSummaryMeta({
      whyItMatters: "Giúp giảm latency cold start tới 40%.",
      caveats: ["Chỉ áp dụng khi bật Fluid Compute."],
      codeOrCommands: [{ label: "Install", language: "bash", code: "yarn add next@16" }],
      signalLevel: "high",
      preset: "deep_technical",
    });
    expect(json).not.toBeNull();
    const parsed = parseNewsSummaryMeta(json);
    expect(parsed?.signalLevel).toBe("high");
    expect(parsed?.preset).toBe("deep_technical");
    expect(parsed?.caveats).toEqual(["Chỉ áp dụng khi bật Fluid Compute."]);
    expect(parseNewsSummaryMeta("not-json")).toBeNull();

    const search = buildNewsSearchText({
      title: "Fluid Compute",
      tldr: "Tối ưu serverless.",
      whyItMatters: "Giảm latency cold start.",
      caveats: ["Giới hạn vùng Singapore"],
    });
    expect(search).toContain("cold start");
    expect(search).toContain("singapore");
  });

  it("validates and parses NewsSource autoDeepSummarize and crawlSince config fields", () => {
    expect(
      CreateNewsSourceSchema.safeParse({
        name: "TikTok @trihuynh.dev2026",
        feedUrl: "https://www.tiktok.com/@trihuynh.dev2026",
        sourceType: "tiktok_profile",
        autoDeepSummarize: true,
        crawlSince: "2026-12-13T00:00:00Z",
      }).success
    ).toBe(true);
    expect(
      UpdateNewsSourceSchema.safeParse({
        autoDeepSummarize: false,
        crawlSince: null,
      }).success
    ).toBe(true);
    expect(
      parseNewsSourceAutoDeepSummarize('{"autoDeepSummarize":true,"lazySummarize":false}')
    ).toBe(true);
    expect(
      parseNewsSourceAutoDeepSummarize('{"autoDeepSummarize":true,"lazySummarize":true}')
    ).toBe(false);
    expect(parseNewsSourceCrawlSince('{"crawlSince":"2026-12-13T00:00:00Z"}')).toBe(
      "2026-12-13T00:00:00.000Z"
    );
    expect(parseNewsSourceCrawlSince('{"crawlSince":"not-a-date"}')).toBeNull();
  });

  it("merges and clears ideStage inside summaryMeta without losing existing metadata", () => {
    const base = serializeNewsSummaryMeta({
      whyItMatters: "Giảm độ trễ truy vấn.",
      signalLevel: "high",
    });
    const stagedJson = mergeIdeStageIntoSummaryMeta(base, {
      stagedAt: "2026-12-13T12:00:00.000Z",
      targetTopicSlug: "ai-architecture",
      writeModeHint: "replace_h2",
      note: "Cập nhật phần cache",
    });
    const parsedStaged = parseNewsSummaryMeta(stagedJson);
    expect(parsedStaged?.signalLevel).toBe("high");
    expect(parsedStaged?.ideStage).toEqual({
      stagedAt: "2026-12-13T12:00:00.000Z",
      targetTopicSlug: "ai-architecture",
      writeModeHint: "replace_h2",
      note: "Cập nhật phần cache",
    });

    const clearedJson = mergeIdeStageIntoSummaryMeta(stagedJson, null);
    const parsedCleared = parseNewsSummaryMeta(clearedJson);
    expect(parsedCleared?.signalLevel).toBe("high");
    expect(parsedCleared?.ideStage).toBeUndefined();
  });

  it("accepts every content-type tag shown in the filter, including recruitment posts", () => {
    expect(NEWS_CONTENT_TYPE_TAGS.map((type) => type.tag)).toEqual(NewsContentTypeTagSchema.options);
    expect(NewsContentTypeTagSchema.safeParse("tuyen-dung").success).toBe(true);
  });
});
