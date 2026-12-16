import { describe, expect, it } from "vitest";
import { extractDigestFacets } from "@/lib/roadmap/digest-content";
import {
  digestTier,
  formatDigestNextReview,
  nextReviewFacet,
  resolveReviewFacet,
} from "@/lib/roadmap/digest-facets";
import {
  classifyAndSortDigestKnown,
  formatDigestDueLabel,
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

    expect(formatDigestDueLabel("unscheduled", null, localNow)).toBe("lần đầu");
    expect(formatDigestDueLabel("due", twoDaysAgo, localNow)).toBe(
      "quá 2 ngày"
    );
    expect(formatDigestDueLabel("due", earlierToday, localNow)).toBe("hôm nay");
    expect(formatDigestUpcomingLabel(laterTonight, localNow)).toContain(
      "Hôm nay"
    );
    const dayAfter = (days: number) =>
      new Date(2026, 11, 16 + days, 1).toISOString();
    expect(formatDigestNextReview(dayAfter(1), localNow)).toBe("ngày mai");
    expect(formatDigestNextReview(dayAfter(8), localNow)).toBe("24/12");
    expect(formatDigestNextReview(dayAfter(20), localNow)).toBe("05/01/2027");
    expect(formatLocalDateKey(localNow)).toBe("2026-12-16");
  });
});

describe("digest-facets: tiers and rotation", () => {
  it("maps intervals to tiers at each boundary", () => {
    expect([null, 0, 6.9, 7, 20.9, 21, 59.9, 60].map(digestTier)).toEqual([
      0, 1, 1, 2, 2, 3, 3, 4,
    ]);
  });

  it("rotates on success, stays on lapse and skips facets the lesson lacks", () => {
    const all = ["overview", "mechanism", "practice", "limits"] as const;
    expect(nextReviewFacet(all, "overview", "good")).toBe("mechanism");
    expect(nextReviewFacet(all, "limits", "hard")).toBe("overview");
    expect(nextReviewFacet(all, "practice", "lapse")).toBe("practice");
    expect(nextReviewFacet(["overview", "limits"], "overview", "easy")).toBe(
      "limits"
    );
    expect(nextReviewFacet(["limits"], "limits", "good")).toBe("limits");
    expect(nextReviewFacet([], null, "good")).toBeNull();
    expect(resolveReviewFacet(["mechanism", "limits"], null)).toBe("mechanism");
    expect(resolveReviewFacet(["mechanism", "limits"], "unknown")).toBe(
      "mechanism"
    );
    expect(resolveReviewFacet(["overview", "limits"], "mechanism")).toBe(
      "limits"
    );
    expect(resolveReviewFacet([], "limits")).toBeNull();
  });
});

describe("digest-content: facets and blocks", () => {
  const text = (value: string) =>
    `<p>${value} dài đủ để thành một đoạn đọc được.</p>`;

  it("finds the four facets in order, whatever the heading order", () => {
    const html = [
      "<h2>4. Lưu ý &amp; Trade-offs</h2>",
      text("Bẫy"),
      '<h2>Ví dụ Áp dụng Thực tế</h2><pre><code class="language-ts">const a = 1 &lt; 2;\n  b();</code></pre>',
      "<h2>Tổng quan &amp; Bài toán</h2>",
      text("Vấn đề"),
      "<h2>Cơ chế Hoạt động</h2><h3>Chi tiết</h3>",
      "<table><tr><th>Tên</th><th>Vai trò</th></tr><tr><td>A</td><td>Một</td></tr></table>",
      "<h2>Nguồn tham khảo</h2>",
      text("Liên kết"),
    ].join("");
    const facets = extractDigestFacets(html, "01. Router");
    expect(facets.map((f) => f.prompt.facet)).toEqual([
      "overview",
      "mechanism",
      "practice",
      "limits",
    ]);
    expect(facets[0].prompt.question).toBe("Router giải quyết việc gì?");
    expect(facets[1].prompt.blocks).toEqual([
      { kind: "table", header: ["Tên", "Vai trò"], rows: [["A", "Một"]] },
    ]);
    expect(facets[2].prompt.blocks).toEqual([
      { kind: "code", text: "const a = 1 < 2;\n  b();" },
    ]);
    expect(facets[1].anchors).toHaveLength(2);
  });

  it("reads Lexical code blocks and never returns markup or scripts", () => {
    const [facet] = extractDigestFacets(
      `<h2>Cơ chế</h2>${text("Chạy")}<code class="block" spellcheck="false">if (a) {<br>  b();<br>}</code><p>Đoạn an toàn<script>alert(1)</script> &lt;img src=x&gt; hiện như chữ.</p>`,
      "Bài"
    );
    expect(facet.prompt.blocks[1]).toEqual({
      kind: "code",
      text: "if (a) {\n  b();\n}",
    });
    expect(JSON.stringify(facet.prompt.blocks)).not.toContain("alert");
  });

  it("clips long text, code and tables, and drops a lead-in without its target", () => {
    const row = "<tr><td>x</td></tr>";
    const [{ prompt }] = extractDigestFacets(
      `<h2>Cơ chế</h2><p>${"từng chữ một ".repeat(80)}</p><p>Các bước được liệt kê như sau:</p><pre>${"dòng\n".repeat(30)}</pre><pre>khối hai</pre><table>${row.repeat(9)}</table>`,
      "Bài"
    );
    expect(prompt.truncated).toBe(true);
    const [first, code, table] = prompt.blocks;
    expect(first.kind === "text" && first.text.length).toBeLessThanOrEqual(480);
    expect(code.kind === "code" && code.text.split("\n")).toHaveLength(15);
    expect(table.kind === "table" && table.rows).toHaveLength(5);
  });

  it("falls back to the first readable section, and to nothing without text", () => {
    const [only] = extractDigestFacets(
      `<h2>Cosine</h2>${text("Đo góc")}`,
      "Vector"
    );
    expect(only.prompt).toMatchObject({
      facet: null,
      question: "Bạn còn nhớ gì về Cosine?",
      anchor: "cosine",
    });
    expect(
      extractDigestFacets("<pre><code>npm test</code></pre>", "Code")
    ).toEqual([]);
    expect(extractDigestFacets("<p>https://example.com/x</p>", "Link")).toEqual(
      []
    );
    expect(extractDigestFacets(null, "Trống")).toEqual([]);
  });
});
