import { describe, expect, it } from "vitest";
import {
  cleanDigestLabel,
  extractDigestPrompt,
} from "@/lib/roadmap/digest-content";
import {
  classifyAndSortDigestKnown,
  formatDigestDueLabel,
  formatDigestLearningLabel,
  formatDigestUpcomingLabel,
  formatLocalDateKey,
  parseUtcMs,
  selectDigestLearningItems,
} from "@/lib/roadmap/digest-order";

describe("digest-order: FSRS-lite classification, timezone, and tie-breaking", () => {
  const now = new Date("2026-12-16T10:00:00Z");

  it("orders due (including exact now & +07:00), unscheduled (null statusUpdatedAt first), and future", () => {
    const fixture = [
      {
        id: "future-1",
        status: "known",
        nextReviewAt: "2026-12-16T17:01:00+07:00", // 10:01Z > now
        statusUpdatedAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "unsched-dated-2",
        status: "known",
        nextReviewAt: null,
        statusUpdatedAt: "2026-12-05T00:00:00Z",
      },
      {
        id: "unsched-dated-1",
        status: "known",
        nextReviewAt: null,
        statusUpdatedAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "unsched-null-b",
        status: "known",
        nextReviewAt: null,
        statusUpdatedAt: null,
      },
      {
        id: "unsched-null-a",
        status: "known",
        nextReviewAt: null,
        statusUpdatedAt: null,
      },
      {
        id: "due-exact-now-tz",
        status: "known",
        nextReviewAt: "2026-12-16T17:00:00+07:00", // exactly 10:00Z
        statusUpdatedAt: null,
      },
      {
        id: "due-overdue",
        status: "known",
        nextReviewAt: "2026-12-14T10:00:00Z",
        statusUpdatedAt: null,
      },
      {
        id: "learning-ignored",
        status: "learning",
        nextReviewAt: "2026-12-01T00:00:00Z",
        statusUpdatedAt: null,
      },
    ];

    const result = classifyAndSortDigestKnown(fixture, now);
    expect(result.due.map((i) => i.id)).toEqual([
      "due-overdue",
      "due-exact-now-tz",
    ]);
    expect(result.unscheduled.map((i) => i.id)).toEqual([
      "unsched-null-a",
      "unsched-null-b",
      "unsched-dated-1",
      "unsched-dated-2",
    ]);
    expect(result.upcoming.map((i) => i.id)).toEqual(["future-1"]);
    expect(result.reviewable.map((i) => i.id)).toEqual([
      "due-overdue",
      "due-exact-now-tz",
      "unsched-null-a",
      "unsched-null-b",
      "unsched-dated-1",
      "unsched-dated-2",
    ]);
  });

  it("breaks equal timestamps deterministically by code-unit id and skips malformed ids/dates", () => {
    const items = [
      {
        id: "b-id",
        status: null,
        nextReviewAt: "2026-12-15T00:00:00Z",
        statusUpdatedAt: null,
      },
      {
        id: "a-id",
        status: "",
        nextReviewAt: "2026-12-15T00:00:00Z",
        statusUpdatedAt: null,
      },
      {
        id: "bad-date",
        status: "known",
        nextReviewAt: "not-a-date",
        statusUpdatedAt: "invalid",
      },
      { id: "   ", status: "known", nextReviewAt: null, statusUpdatedAt: null },
    ];
    const result = classifyAndSortDigestKnown(items, now);
    expect(result.due.map((i) => i.id)).toEqual(["a-id", "b-id"]);
    expect(result.unscheduled.map((i) => i.id)).toEqual(["bad-date"]);
    expect(parseUtcMs("bad-date")).toBeNull();
  });

  it("selects up to 2 learning items prioritizing >= 14 days and falling back to updatedAt", () => {
    const items = [
      {
        id: "l-recent",
        status: "learning",
        statusUpdatedAt: "2026-12-10T10:00:00Z",
        updatedAt: "2026-12-10T10:00:00Z",
      },
      {
        id: "l-stale-fallback",
        status: "learning",
        statusUpdatedAt: null,
        updatedAt: "2026-11-25T10:00:00Z",
      },
      {
        id: "l-stale-oldest",
        status: "learning",
        statusUpdatedAt: "2026-11-20T10:00:00Z",
        updatedAt: "2026-12-15T10:00:00Z",
      },
    ];
    const picked = selectDigestLearningItems(items, now, 2);
    expect(picked.map((p) => p.item.id)).toEqual([
      "l-stale-oldest",
      "l-stale-fallback",
    ]);
    expect(picked.every((p) => p.isStale)).toBe(true);
  });

  it("formats labels distinctly and never marks unscheduled lessons as overdue", () => {
    const localNow = new Date(2026, 11, 16, 10, 0, 0);
    const twoDaysAgo = new Date(2026, 11, 14, 18, 0, 0).toISOString();
    const earlierToday = new Date(2026, 11, 16, 7, 30, 0).toISOString();
    const laterTonight = new Date(2026, 11, 16, 21, 15, 0).toISOString();

    expect(formatDigestDueLabel("unscheduled", null, localNow)).toBe(
      "Chưa có lịch"
    );
    expect(formatDigestDueLabel("due", twoDaysAgo, localNow)).toBe(
      "Quá hạn 2 ngày"
    );
    expect(formatDigestDueLabel("due", earlierToday, localNow)).toBe("Đến hạn");
    expect(formatDigestUpcomingLabel(laterTonight, localNow)).toContain(
      "Hôm nay"
    );
    expect(formatDigestLearningLabel(twoDaysAgo, localNow)).toBe(
      "Đang học 2 ngày"
    );
    expect(formatLocalDateKey(localNow)).toBe("2026-12-16");
  });
});

describe("digest-content: safe plain-text prompt extraction", () => {
  it("picks first qualifying h2/h3 with matching ADR-0014 anchor and skips reference/code-only sections", () => {
    const html = [
      "<h2>Tài liệu tham khảo</h2>",
      "<p>Đây là danh sách tài liệu tham khảo dài hơn hai mươi ký tự để kiểm tra bỏ qua.</p>",
      "<h2>Mục chỉ có code</h2>",
      "<pre><code>const a = 1; const b = 2;</code></pre>",
      "<h2>Cosine similarity &amp; Dot Product</h2>",
      '<p>Cosine similarity đo góc giữa hai vector embedding trong không gian nhiều chiều.<span data-provenance-ref="uuid-1"></span></p>',
      "<p>Công thức chuẩn hoá độ dài giúp so sánh văn bản dài và ngắn ổn định hơn.<script>alert(1)</script></p>",
    ].join("");

    const prompt = extractDigestPrompt(html, "Vector Embeddings");
    expect(prompt).not.toBeNull();
    expect(prompt).toMatchObject({
      kind: "heading",
      promptTopic: "Cosine similarity & Dot Product",
      anchor: "cosine-similarity-dot-product",
      truncated: false,
    });
    expect(prompt?.excerptParagraphs[0]).toContain("Cosine similarity đo góc");
    expect(prompt?.excerptParagraphs.join(" ")).not.toContain("<script>");
    expect(prompt?.excerptParagraphs.join(" ")).not.toContain("alert(1)");
  });

  it("falls back to intro when headings are absent or empty and returns null for code-only/image-only content", () => {
    const introOnly =
      "<p>Hybrid search kết hợp điểm từ khoá BM25 và tìm kiếm ngữ nghĩa bằng vector để tăng độ phủ.</p>";
    const introPrompt = extractDigestPrompt(introOnly, "Hybrid Search");
    expect(introPrompt).toEqual({
      kind: "intro",
      promptTopic: "Hybrid Search",
      excerptParagraphs: [
        "Hybrid search kết hợp điểm từ khoá BM25 và tìm kiếm ngữ nghĩa bằng vector để tăng độ phủ.",
      ],
      anchor: null,
      truncated: false,
    });

    expect(
      extractDigestPrompt("<pre><code>npm test</code></pre>", "Code Only")
    ).toBeNull();
    expect(
      extractDigestPrompt(
        '<p><img src="https://example.com/a.png" /></p>',
        "Image Only"
      )
    ).toBeNull();
    expect(
      extractDigestPrompt("<p>https://example.com/only-link</p>", "Link Only")
    ).toBeNull();
    expect(extractDigestPrompt("   ", "Empty")).toBeNull();
  });

  it("truncates excerpts longer than 480 characters cleanly", () => {
    const longText =
      "Vector quantization giúp nén bộ nhớ chỉ mục xuống nhiều lần. "
        .repeat(15)
        .trim();
    const prompt = extractDigestPrompt(
      `<h2>Nén vector</h2><p>${longText}</p>`,
      "Quantization"
    );
    expect(prompt?.truncated).toBe(true);
    expect(prompt?.excerptParagraphs[0].length).toBeLessThanOrEqual(480);
    expect(prompt?.excerptParagraphs[0].endsWith("…")).toBe(true);
  });

  it("cleans generic template headings into intro prompts, expands colon lists, decodes entities, and truncates on word boundary", () => {
    expect(cleanDigestLabel("01. Tầng Dữ liệu ·")).toBe("Tầng Dữ liệu");
    expect(cleanDigestLabel("2.1) Bước xử lý:")).toBe("Bước xử lý");

    const templateHtml = [
      "<h2>Tổng quan &amp; Bài toán</h2>",
      "<p><span>[!INFO]</span> Router &rarr; chọn nhánh hợp lệ&nbsp;&#8217;nhanh&#8217; cho câu hỏi (https://example.com) ():</p>",
      "<ul>",
      "<li>Phân loại câu hỏi theo ngữ cảnh hiện tại của học viên.</li>",
      "<li>Giữ nguyên lịch sử hội thoại ngắn để giảm độ trễ.</li>",
      "<li>Mục thứ ba vượt giới hạn hai gạch đầu dòng.</li>",
      "</ul>",
    ].join("");
    const introPrompt = extractDigestPrompt(
      templateHtml,
      "01. Kiến trúc Router"
    );
    expect(introPrompt).toMatchObject({
      kind: "intro",
      promptTopic: "Kiến trúc Router",
      anchor: "tong-quan-bai-toan",
      truncated: true,
    });
    expect(introPrompt?.excerptParagraphs[0]).toBe(
      "Router → chọn nhánh hợp lệ ’nhanh’ cho câu hỏi:"
    );
    expect(introPrompt?.excerptParagraphs).toHaveLength(3);
    expect(introPrompt?.excerptParagraphs[1]).toMatch(/^• Phân loại/);
    expect(introPrompt?.excerptParagraphs[2]).toMatch(/^• Giữ nguyên/);

    const matchingHeading = extractDigestPrompt(
      "<h2>Vector Indexing</h2><p>Chỉ mục vector tăng tốc tìm kiếm láng giềng gần nhất trên tập lớn.</p>",
      "Vector Indexing"
    );
    expect(matchingHeading?.kind).toBe("intro");

    const numberedHeading = extractDigestPrompt(
      "<h3>1. Mẫu Donut / Slot Composition:</h3><p>Truyền Server Component qua children giúp tránh kéo mã server xuống client.</p>",
      "Ranh giới RSC"
    );
    expect(numberedHeading).toMatchObject({
      kind: "heading",
      promptTopic: "Mẫu Donut / Slot Composition",
    });

    const words = Array.from({ length: 70 }, (_, i) => `token${i}word`).join(
      " "
    );
    const truncated = extractDigestPrompt(
      `<h2>Long</h2><p>${words}</p>`,
      "Long Lesson"
    );
    expect(truncated?.truncated).toBe(true);
    const out = truncated?.excerptParagraphs[0] ?? "";
    expect(out.endsWith("…")).toBe(true);
    const withoutEllipsis = out.slice(0, -1);
    expect(words.startsWith(withoutEllipsis)).toBe(true);
    expect(words[withoutEllipsis.length]).toBe(" ");
  });
});
