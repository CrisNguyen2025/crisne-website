import { describe, expect, it } from "vitest";
import type { NewsItemDto } from "@/lib/news/schemas";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";
import {
  deriveLessonTitle,
  isLowSignalStatement,
  pickMajorityTarget,
  prepareBatchStatementDrafts,
} from "@/lib/provenance/statement-dedupe";

function makeItem(overrides: Partial<NewsItemDto> = {}): NewsItemDto {
  return {
    id: "n-1",
    slug: null,
    sourceUrl: "https://example.com/post",
    canonicalUrl: "https://example.com/post",
    domain: "example.com",
    platform: "article",
    origin: "share",
    sourceId: null,
    title: "Contextual Retrieval Guide",
    author: null,
    thumbnailUrl: null,
    tldr: "Tóm tắt",
    takeaways: [],
    tags: ["rag"],
    personalNote: null,
    ingestStatus: "ready",
    reviewStatus: "published",
    readState: "read",
    isSaved: true,
    extractionMethod: "article",
    extractionError: null,
    possibleDuplicateOfId: null,
    publishedAt: null,
    dismissedAt: null,
    archivedAt: null,
    compactSummary: null,
    createdAt: "2026-11-30T00:00:00.000Z",
    updatedAt: "2026-11-30T00:00:00.000Z",
    ...overrides,
  };
}

describe("statement-dedupe helpers", () => {
  it("flags low-signal CTA and fluff statements", () => {
    expect(isLowSignalStatement("Subscribe to our newsletter for weekly updates!")).toBe(true);
    expect(isLowSignalStatement("Follow để xem phần 2 và bấm vào giỏ hàng nhé!")).toBe(true);
    expect(isLowSignalStatement("Tóm lại, công nghệ này rất hay.")).toBe(true);
    expect(isLowSignalStatement("**Prompt Caching** giảm 90% chi phí prefix token.")).toBe(false);
  });

  it("deduplicates overlapping statements across items keeping the longer phrasing and auto-unchecks low-signal ones", () => {
    const itemA = makeItem({
      id: "a",
      title: "Bài A",
      takeaways: [
        "**Contextual Retrieval** gắn tiền tố ngữ cảnh vào từng chunk.",
        "Subscribe to our newsletter!",
      ],
    });
    const itemB = makeItem({
      id: "b",
      title: "Bài B",
      takeaways: [
        "**Contextual Retrieval** gắn tiền tố ngữ cảnh ngắn vào từng chunk trước khi tạo vector embedding.",
        "**BM25** kết hợp dense vector giúp tăng recall rõ rệt.",
      ],
    });

    const result = prepareBatchStatementDrafts([itemA, itemB], {});
    expect(result.autoFilteredCount).toBe(2);

    const draftsA = result.draftsByItemId["a"];
    expect(draftsA[0].isSelected).toBe(false);
    expect(draftsA[0].duplicateOfTitle).toBe("Bài B");
    expect(draftsA[1].isSelected).toBe(false);
    expect(draftsA[1].isLowSignal).toBe(true);

    const draftsB = result.draftsByItemId["b"];
    expect(draftsB[0].isSelected).toBe(true);
    expect(draftsB[1].isSelected).toBe(true);
  });

  it("caps total selected statements to MAX_STATEMENTS_PER_BATCH when creating drafts", () => {
    const concepts = [
      "BM25", "HNSW", "RRF", "CrossEncoder", "HyDE", "ColBERT", "Chunking", "Tokenization", "Quantization",
      "LoRA", "QLoRA", "DPO", "RLHF", "FlashAttention", "PagedAttention", "Speculative", "RoPE", "RMSNorm",
      "Turso", "LibSQL", "Prisma", "ServerActions", "Turbopack", "RSC", "Suspense", "Hydration", "Lexical",
      "WebSockets", "SSE", "gRPC", "Protobuf", "Redis", "Valkey", "ClickHouse", "DuckDB", "Parquet",
    ];
    const items = Array.from({ length: 4 }, (_, idx) =>
      makeItem({
        id: `item-${idx}`,
        title: `Bài ${idx}`,
        takeaways: Array.from(
          { length: 9 },
          (_, tIdx) => `${concepts[idx * 9 + tIdx]} solves latency bottleneck #${idx * 9 + tIdx + 1} cleanly.`
        ),
      })
    );

    const result = prepareBatchStatementDrafts(items, {}, 30);
    const totalSelected = items.reduce(
      (sum, it) => sum + (result.draftsByItemId[it.id] ?? []).filter((d) => d.isSelected).length,
      0
    );
    expect(totalSelected).toBe(30);
  });

  it("resolves append_to_lesson on versionUpdateHint/duplicateWarning and majority-votes Topic otherwise", () => {
    const item1 = makeItem({ id: "1", title: "[Hot] Hybrid RAG v2 | DevBlog" });
    const item2 = makeItem({ id: "2", title: "Reranking Notes" });
    const item3 = makeItem({ id: "3", title: "CSS Grid Tips" });

    const updateMatches: Record<string, MatchLessonsResponseDto> = {
      "1": {
        suggestedTopicSlug: "ai-arch",
        suggestedTopicTitle: "AI Architecture",
        suggestedSection: "RAG",
        recommendedAction: "append_update",
        suggestedLessonTitle: "Hybrid RAG v2",
        matches: [
          {
            lessonId: "l-rag",
            lessonSlug: "hybrid-rag",
            title: "Hybrid RAG",
            topicSlug: "ai-arch",
            topicTitle: "AI Architecture",
            section: "RAG",
            score: 0.9,
            duplicateWarning: false,
            versionUpdateHint: true,
          },
        ],
      },
    };
    const appendTarget = pickMajorityTarget([item1], updateMatches);
    expect(appendTarget.mode).toBe("append_to_lesson");
    expect(appendTarget.lessonId).toBe("l-rag");
    expect(appendTarget.topicSlug).toBe("ai-arch");
    expect(deriveLessonTitle([item1], updateMatches)).toBe("Hybrid RAG v2");

    const voteMatches: Record<string, MatchLessonsResponseDto> = {
      "1": {
        suggestedTopicSlug: "ai-arch",
        suggestedTopicTitle: "AI Architecture",
        suggestedSection: "Retrieval",
        confidence: 0.85,
        matches: [],
      },
      "2": {
        suggestedTopicSlug: "ai-arch",
        suggestedTopicTitle: "AI Architecture",
        suggestedSection: "Retrieval",
        confidence: 0.8,
        matches: [],
      },
      "3": {
        suggestedTopicSlug: "frontend",
        suggestedTopicTitle: "Frontend",
        suggestedSection: "CSS",
        confidence: 0.9,
        matches: [],
      },
    };
    const majority = pickMajorityTarget([item1, item2, item3], voteMatches);
    expect(majority.mode).toBe("create_lesson");
    expect(majority.topicSlug).toBe("ai-arch");
    expect(majority.section).toBe("Retrieval");
    expect(deriveLessonTitle([item1], {})).toBe("Hybrid RAG v2");
  });
});
