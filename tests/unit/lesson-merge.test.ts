import { describe, expect, it } from "vitest";
import {
  ensureHtml,
  insertIntoH2Section,
  mergeDraftIntoContent,
  replaceH2Section,
} from "@/lib/provenance/lesson-merge";
import { buildProvenanceMarker } from "@/lib/provenance/markers";
import { stripProvenanceMarkers } from "@/lib/publication/lesson-adapter";

const KEY_OLD = "11111111-1111-4111-8111-111111111111";
const KEY_S1 = "22222222-2222-4222-8222-222222222222";
const KEY_S2 = "33333333-3333-4333-8333-333333333333";

const markerFor = (id: string) => {
  if (id === "S1") return buildProvenanceMarker(KEY_S1);
  if (id === "S2") return buildProvenanceMarker(KEY_S2);
  return buildProvenanceMarker(KEY_OLD);
};

describe("lesson-merge", () => {
  it("inserts into the 2nd of 3 H2 sections and preserves existing markers", () => {
    const oldMarker = buildProvenanceMarker(KEY_OLD);
    const existing =
      `<h2>Tổng quan</h2><p>Mở đầu.</p>` +
      `<h2>Kiến trúc</h2><p>Ý cũ.${oldMarker}</p>` +
      `<h2>Ví dụ</h2><p>Minh hoạ.</p>`;

    const result = mergeDraftIntoContent(
      existing,
      [
        {
          placement: "existing_h2",
          heading: "Kiến trúc",
          blocks: [{ text: "Ý mới.", statementIds: ["S1"] }],
        },
      ],
      markerFor
    );

    expect(result.relocatedSections).toEqual([]);
    expect(result.html).toContain(`Ý cũ.${oldMarker}</p><p>Ý mới.${buildProvenanceMarker(KEY_S1)}</p><h2>Ví dụ</h2>`);
  });

  it("matches H2 tags that have HTML attributes", () => {
    const existing = `<h2 id="arch" class="heading">Kiến trúc</h2><p>Cũ.</p><h2>Kết luận</h2><p>Hết.</p>`;
    const inserted = insertIntoH2Section(existing, "Kiến trúc", "<p>Mới.</p>");

    expect(inserted.found).toBe(true);
    expect(inserted.html).toBe(
      `<h2 id="arch" class="heading">Kiến trúc</h2><p>Cũ.</p><p>Mới.</p><h2>Kết luận</h2><p>Hết.</p>`
    );
  });

  it("inserts into the first matching H2 when duplicate headings exist", () => {
    const existing = `<h2>Ghi chú</h2><p>Mục 1.</p><h2>Ghi chú</h2><p>Mục 2.</p>`;
    const inserted = insertIntoH2Section(existing, "Ghi chú", "<p>Chèn.</p>");

    expect(inserted.found).toBe(true);
    expect(inserted.html).toBe(
      `<h2>Ghi chú</h2><p>Mục 1.</p><p>Chèn.</p><h2>Ghi chú</h2><p>Mục 2.</p>`
    );
  });

  it("relocates unmatched existing_h2 to a new H2 at the end and reports relocatedSections", () => {
    const existing = `<h2>Tổng quan</h2><p>Giới thiệu.</p>`;
    const result = mergeDraftIntoContent(
      existing,
      [
        {
          placement: "existing_h2",
          heading: "Mục đã đổi tên",
          blocks: [{ text: "Nội dung.", statementIds: ["S1"] }],
        },
      ],
      markerFor
    );

    expect(result.relocatedSections).toEqual(["Mục đã đổi tên"]);
    expect(result.html).toContain(
      `<h2>Mục đã đổi tên</h2><p>Nội dung.${buildProvenanceMarker(KEY_S1)}</p>`
    );
  });

  it("converts plain-text content into paragraphs via ensureHtml", () => {
    expect(ensureHtml("Đoạn 1\nDòng 2\n\nĐoạn 2")).toBe("<p>Đoạn 1<br>Dòng 2</p><p>Đoạn 2</p>");
  });

  it("handles empty content cleanly", () => {
    const result = mergeDraftIntoContent(
      "",
      [
        {
          placement: "new_h2",
          heading: "Khởi tạo",
          blocks: [{ text: "Ý đầu.", statementIds: ["S1"] }],
        },
      ],
      markerFor
    );

    expect(result.relocatedSections).toEqual([]);
    expect(result.html).toBe(`<h2>Khởi tạo</h2><p>Ý đầu.${buildProvenanceMarker(KEY_S1)}</p>`);
  });

  it("escapes script tags in text and headings", () => {
    const result = mergeDraftIntoContent(
      "",
      [
        {
          placement: "new_h2",
          heading: "XSS <script>alert(1)</script>",
          blocks: [
            {
              subheading: "Sub <b>tag</b>",
              text: "Nội dung <script>evil()</script>",
              statementIds: ["S1"],
            },
          ],
        },
      ],
      markerFor
    );

    expect(result.html).not.toContain("<script>");
    expect(result.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(result.html).toContain("<h3>Sub &lt;b&gt;tag&lt;/b&gt;</h3>");
    expect(result.html).toContain("&lt;script&gt;evil()&lt;/script&gt;");
  });

  it("renders new_h2 with subheading and multiple markers", () => {
    const result = mergeDraftIntoContent(
      `<h2>Tổng quan</h2><p>Cũ.</p>`,
      [
        {
          placement: "new_h2",
          heading: "Cập nhật 2026",
          blocks: [
            {
              subheading: "Agentic RAG",
              text: "Gộp từ hai nguồn.",
              statementIds: ["S1", "S2"],
            },
          ],
        },
      ],
      markerFor
    );

    expect(result.html).toBe(
      `<h2>Tổng quan</h2><p>Cũ.</p><h2>Cập nhật 2026</h2><h3>Agentic RAG</h3><p>Gộp từ hai nguồn.${buildProvenanceMarker(KEY_S1)}${buildProvenanceMarker(KEY_S2)}</p>`
    );
  });

  it("renders bullet_list, callout, and code blocks with provenance markers and strips empty code marker paragraphs for /p", () => {
    const result = mergeDraftIntoContent(
      "",
      [
        {
          placement: "new_h2",
          heading: "Thực hành",
          blocks: [
            {
              kind: "bullet_list",
              text: "- Bước 1\n- Bước 2",
              items: ["Bước 1", "Bước 2"],
              statementIds: ["S1"],
            },
            {
              kind: "callout",
              calloutTone: "warning",
              text: "Cẩn thận cache invalidation.",
              statementIds: ["S2"],
            },
            {
              kind: "code",
              language: "bash",
              text: "yarn next build --turbopack",
              statementIds: ["S1"],
            },
          ],
        },
      ],
      markerFor
    );

    expect(result.html).toContain(
      `<ul><li>Bước 1</li><li>Bước 2${buildProvenanceMarker(KEY_S1)}</li></ul>`
    );
    expect(result.html).toContain(
      `<blockquote data-callout-type="warning"><p>Cẩn thận cache invalidation.${buildProvenanceMarker(KEY_S2)}</p></blockquote>`
    );
    expect(result.html).toContain(
      `<pre><code class="language-bash">yarn next build --turbopack</code></pre><p>${buildProvenanceMarker(KEY_S1)}</p>`
    );

    const stripped = stripProvenanceMarkers(result.html);
    expect(stripped).not.toContain("data-provenance-ref");
    expect(stripped).not.toContain("<p></p>");
  });

  it("replaceH2Section replaces only the target H2 body and preserves sibling sections", () => {
    const html = [
      `<h2>Tổng quan</h2><p>Giới thiệu.${buildProvenanceMarker(KEY_S1)}</p>`,
      `<h2>Kiến trúc</h2><p>Nội dung cũ.${buildProvenanceMarker(KEY_S2)}</p>`,
      `<h2>Ví dụ</h2><p>Minh hoạ.</p>`,
    ].join("");

    const result = replaceH2Section(html, "Kiến trúc", `<p>Bản viết mới sạch sẽ.</p>`);

    expect(result.found).toBe(true);
    expect(result.html).toBe(
      [
        `<h2>Tổng quan</h2><p>Giới thiệu.${buildProvenanceMarker(KEY_S1)}</p>`,
        `<h2>Kiến trúc</h2><p>Bản viết mới sạch sẽ.</p>`,
        `<h2>Ví dụ</h2><p>Minh hoạ.</p>`,
      ].join("")
    );
    expect(result.html).not.toContain(KEY_S2);
  });

  it("mergeDraftIntoContent supports placement replace_h2 and relocates missing H2 to new_h2", () => {
    const html = `<h2>Tổng quan</h2><p>Giới thiệu.</p><h2>Kiến trúc</h2><p>Cũ.${buildProvenanceMarker(KEY_S1)}</p><h2>Ví dụ</h2><p>Sau.</p>`;

    const replaced = mergeDraftIntoContent(
      html,
      [
        {
          placement: "replace_h2",
          heading: "Kiến trúc",
          blocks: [{ text: "Kiến trúc mới.", statementIds: ["S2"] }],
        },
        {
          placement: "replace_h2",
          heading: "Mục chưa có",
          blocks: [{ text: "Mục bổ sung.", statementIds: ["S1"] }],
        },
      ],
      markerFor
    );

    expect(replaced.relocatedSections).toEqual(["Mục chưa có"]);
    expect(replaced.html).toBe(
      `<h2>Tổng quan</h2><p>Giới thiệu.</p><h2>Kiến trúc</h2><p>Kiến trúc mới.${buildProvenanceMarker(KEY_S2)}</p><h2>Ví dụ</h2><p>Sau.</p><h2>Mục chưa có</h2><p>Mục bổ sung.${buildProvenanceMarker(KEY_S1)}</p>`
    );
  });
});
