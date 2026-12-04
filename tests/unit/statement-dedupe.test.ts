import { describe, expect, it } from "vitest";
import type { NewsItemDto } from "@/lib/news/schemas";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";
import {
  buildRawDrafts,
  deriveLessonTitle,
  detectMixedTopics,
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

  it("includes summaryMeta caveats with kind='caveat' while never injecting personalNote, detects mixed topics, and respects majority for appendTarget", () => {
    const itemWithCaveat = makeItem({
      id: "cav-1",
      title: "Fluid Compute Notes",
      takeaways: ["Fluid Compute tối ưu độ trễ hàm serverless bằng xử lý đồng thời."],
      personalNote: "GHI_CHU_RIENG_TU_TUYET_DOI_KHONG_DUOC_VAO_LESSON",
      summaryMeta: {
        whyItMatters: "Giảm chi phí idle.",
        caveats: ["Không hỗ trợ WebSocket giữ kết nối quá 5 phút."],
        codeOrCommands: [],
        signalLevel: "high",
      },
    });
    const prepared = prepareBatchStatementDrafts([itemWithCaveat], {});
    const drafts = prepared.draftsByItemId["cav-1"];
    expect(drafts).toHaveLength(2);
    expect(drafts[0].kind).toBe("takeaway");
    expect(drafts[1]).toEqual({
      original: "Không hỗ trợ WebSocket giữ kết nối quá 5 phút.",
      text: "Không hỗ trợ WebSocket giữ kết nối quá 5 phút.",
      isSelected: true,
      kind: "caveat",
    });
    expect(drafts.some((d) => d.text.includes("GHI_CHU_RIENG_TU"))).toBe(false);

    const a1 = makeItem({ id: "a1" });
    const a2 = makeItem({ id: "a2" });
    const b1 = makeItem({ id: "b1" });
    const mixedMatches: Record<string, MatchLessonsResponseDto> = {
      a1: { suggestedTopicSlug: "ai", suggestedTopicTitle: "AI", suggestedSection: "RAG", matches: [], confidence: 0.8 },
      a2: { suggestedTopicSlug: "ai", suggestedTopicTitle: "AI", suggestedSection: "RAG", matches: [], confidence: 0.85 },
      b1: {
        suggestedTopicSlug: "css",
        suggestedTopicTitle: "CSS",
        suggestedSection: "Layout",
        recommendedAction: "append_update",
        matches: [
          {
            lessonId: "l-css",
            lessonSlug: "grid",
            title: "CSS Grid",
            topicSlug: "css",
            topicTitle: "CSS",
            section: "Layout",
            score: 0.9,
            duplicateWarning: false,
            versionUpdateHint: true,
          },
        ],
      },
    };
    const mixed = detectMixedTopics([a1, a2, b1], mixedMatches);
    expect(mixed.isMixed).toBe(true);
    expect(mixed.topics.map((t) => t.slug)).toEqual(["ai", "css"]);

    const resolved = pickMajorityTarget([a1, a2, b1], mixedMatches);
    expect(resolved.mode).toBe("create_lesson");
    expect(resolved.topicSlug).toBe("ai");
  });

  it("caps single rich source at MAX_STATEMENTS_PER_INTEGRATION (14) and enforces MAX_STATEMENTS_PER_BATCH (30) across pre-existing clusters", async () => {
    const { MAX_STATEMENTS_PER_INTEGRATION, ProcessBatchRequestSchema } = await import(
      "@/lib/provenance/schemas"
    );
    const { buildSynthesizeRequest, buildSynthesizeSources, validateSynthesisForm } = await import(
      "@/components/news/process/types"
    );

    const distinctTopics = [
      "raft consensus leader election",
      "bloom filter false positive",
      "epoll kqueue socket buffer",
      "mvcc snapshot write skew",
      "lsm compaction memtable wal",
      "simd avx512 cache line",
      "quic http3 stream multiplexing",
      "ebpf xdp packet filter",
      "wasm wasi linear memory",
      "crdt vector clock gossip",
      "parquet columnar dictionary rle",
      "hnsw graph recall beam",
    ];
    const richItem = makeItem({
      id: "rich-1",
      title: "Rich Architecture Paper",
      takeaways: distinctTopics.map((phrase, idx) => `${phrase} benchmark p95 ${idx + 10}ms`),
      summaryMeta: {
        whyItMatters: "Core scaling architecture",
        caveats: [
          "sticky session affinity balancer required",
          "cold start heap allocation overhead",
          "legacy http1 proxy framing unsupported",
        ],
        codeOrCommands: [],
        signalLevel: "high",
        preset: "deep_technical",
      },
    });

    const singlePrepared = prepareBatchStatementDrafts([richItem], {});
    const singleSources = buildSynthesizeSources([richItem], singlePrepared.draftsByItemId, {}, true);
    expect(singleSources[0].statements.length).toBe(MAX_STATEMENTS_PER_INTEGRATION);
    expect(
      validateSynthesisForm({
        mode: "create_lesson",
        topicMode: "existing",
        topicSlug: "sys",
        newTopicTitle: "",
        title: "Rich Architecture",
        lessonId: "",
        selectedCount: 1,
        sources: singleSources,
      })
    ).toBeNull();
    const serverCheck = ProcessBatchRequestSchema.safeParse(
      buildSynthesizeRequest({
        mode: "create_lesson",
        topicMode: "existing",
        topicSlug: "sys",
        newTopicTitle: "",
        section: "",
        title: "Rich Architecture",
        status: "target",
        lessonId: "",
        relatedLessons: [],
        sources: singleSources,
      })
    );
    expect(serverCheck.success).toBe(true);

    // Pre-existing cached clusters totaling 36 selected statements still trim down to <= 30
    const clusterItems = Array.from({ length: 6 }, (_, i) =>
      makeItem({
        id: `c-${i}`,
        title: `Cluster item ${i}`,
        takeaways: Array.from(
          { length: 6 },
          (_, k) =>
            `${distinctTopics[(i * 6 + k) % distinctTopics.length]} node${i}slot${k} p95 ${i * 19 + k}ms`
        ),
      })
    );
    const preExisting: Record<string, ReturnType<typeof buildRawDrafts>> = {};
    for (const item of clusterItems) {
      preExisting[item.id] = buildRawDrafts(item.takeaways, item.tldr);
    }
    const combined = prepareBatchStatementDrafts(clusterItems, preExisting);
    const combinedSelected = Object.values(combined.draftsByItemId)
      .flat()
      .filter((d) => d.isSelected).length;
    expect(combinedSelected).toBeLessThanOrEqual(30);
  });
});
