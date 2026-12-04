// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  LessonDraftPreview,
  type LessonDraftPreviewProps,
} from "@/components/news/LessonDraftPreview";

function makeProps(overrides: Partial<LessonDraftPreviewProps> = {}): LessonDraftPreviewProps {
  return {
    mode: "draft",
    isLoading: false,
    lessonMode: "append_to_lesson",
    lessonContent:
      "<h2>Tổng quan</h2><p>Nội dung tổng quan.</p><h2>Kiến trúc</h2><p>Nội dung kiến trúc.</p><h2>Ví dụ</h2><p>Nội dung ví dụ.</p>",
    sections: [
      {
        placement: "existing_h2",
        heading: "Kiến trúc",
        blocks: [
          {
            subheading: "MCP",
            text: "Đoạn mới 1 từ Abot.",
            statementIds: ["S1", "S2"],
          },
          {
            text: "Đoạn mới 2 từ Abot.",
            statementIds: ["S3"],
          },
        ],
      },
    ],
    skipped: [{ statementId: "S4", reason: "covered_in_lesson" }],
    statementTextById: {
      S1: "Ý 1",
      S2: "Ý 2",
      S3: "Ý 3",
      S4: "Ý đã có trong bài",
    },
    rawStatements: [
      { id: "S1", text: "Ý 1" },
      { id: "S2", text: "Ý 2" },
    ],
    originalBlockTextByKey: {
      "S1,S2": "Đoạn mới 1 từ Abot.",
      S3: "Đoạn mới 2 từ Abot.",
    },
    editedBlocks: 0,
    removedBlocks: 0,
    restoredSkipped: 0,
    onChange: vi.fn(),
    onSwitchToRaw: vi.fn(),
    onArchiveInstead: vi.fn(),
    ...overrides,
  };
}

describe("LessonDraftPreview", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("collapses unchanged old H2 sections and expands H2 sections with new blocks", () => {
    render(<LessonDraftPreview {...makeProps()} />);

    const overviewBtn = screen.getByRole("button", { name: /Tổng quan/i });
    const archBtn = screen.getByRole("button", { name: /Kiến trúc/i });
    const exampleBtn = screen.getByRole("button", { name: /Ví dụ/i });

    expect(overviewBtn.getAttribute("aria-expanded")).toBe("false");
    expect(archBtn.getAttribute("aria-expanded")).toBe("true");
    expect(exampleBtn.getAttribute("aria-expanded")).toBe("false");

    expect(screen.queryByText("Nội dung tổng quan.")).toBeNull();
    expect(screen.getByText("Đoạn mới 1 từ Abot.")).toBeTruthy();

    fireEvent.click(overviewBtn);
    expect(overviewBtn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Nội dung tổng quan.")).toBeTruthy();
  });

  it("cycles through new blocks with jump chip and updates aria-live announcement", () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    render(<LessonDraftPreview {...makeProps()} />);
    const jumpBtn = screen.getByRole("button", { name: /2 đoạn mới/i });

    fireEvent.click(jumpBtn);
    expect(screen.getByText("Đoạn 1/2")).toBeTruthy();
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);

    fireEvent.click(jumpBtn);
    expect(screen.getByText("Đoạn 2/2")).toBeTruthy();

    fireEvent.click(jumpBtn);
    expect(screen.getByText("Đoạn 1/2")).toBeTruthy();
  });

  it("edits, moves section, and removes a block via bottom sheet and updates counters", () => {
    const onChange = vi.fn();
    render(<LessonDraftPreview {...makeProps({ onChange })} />);

    const optionButtons = screen.getAllByRole("button", { name: "Tuỳ chọn đoạn" });
    fireEvent.click(optionButtons[0]);

    const textarea = screen.getByLabelText("Sửa đoạn") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Đoạn mới đã sửa." } });

    const select = screen.getByLabelText("Đổi mục") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "Tổng quan" } });

    fireEvent.click(screen.getByRole("button", { name: "Lưu đoạn" }));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        editedBlocks: 1,
        removedBlocks: 0,
      })
    );
    const nextSections = onChange.mock.calls[0][0].sections;
    expect(nextSections.some((s: { heading: string }) => s.heading === "Tổng quan")).toBe(true);

    // Re-open and remove block
    fireEvent.click(screen.getAllByRole("button", { name: "Tuỳ chọn đoạn" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Bỏ khối" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        removedBlocks: 1,
      })
    );
  });

  it("restores a skipped statement into a block and increments restoredSkipped", () => {
    const onChange = vi.fn();
    render(<LessonDraftPreview {...makeProps({ onChange })} />);

    fireEvent.click(screen.getByRole("button", { name: /1 ý bỏ qua/i }));
    expect(screen.getByText("Bài đã có")).toBeTruthy();
    expect(screen.getByText("Ý đã có trong bài")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /1 ý bỏ qua/ }));
    fireEvent.click(screen.getByRole("button", { name: "Khôi phục" }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        skipped: [],
        restoredSkipped: 1,
      })
    );
  });

  it("shows Vietnamese fallback banner in raw mode", () => {
    render(
      <LessonDraftPreview
        {...makeProps({
          mode: "raw",
          rawReason: "timeout",
          sections: [],
        })}
      />
    );

    expect(screen.getByText("Abot phản hồi chậm — đang dùng bản thô")).toBeTruthy();
    expect(screen.getByText("Ý 1")).toBeTruthy();
  });

  it("renders raw HTML-like text safely as plain text in new blocks", () => {
    render(
      <LessonDraftPreview
        {...makeProps({
          sections: [
            {
              placement: "new_h2",
              heading: "Bảo mật",
              blocks: [{ text: '<img src=x onerror="alert(1)">', statementIds: ["S1"] }],
            },
          ],
        })}
      />
    );

    expect(screen.getByText('<img src=x onerror="alert(1)">')).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("matches an existing H2 holding an HTML entity the same way the server does", () => {
    render(
      <LessonDraftPreview
        {...makeProps({
          lessonContent: "<h2>Tổng quan</h2><p>A.</p><h2>Props &amp; State</h2><p>B.</p>",
          sections: [
            {
              placement: "existing_h2",
              heading: "Props & State",
              blocks: [{ text: "Đoạn về props.", statementIds: ["S1"] }],
            },
          ],
        })}
      />
    );

    const propsBtn = screen.getByRole("button", { name: /Props & State/ });
    expect(propsBtn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByText("(mục mới)")).toBeNull();
    expect(screen.queryByText(/&amp;/)).toBeNull();
  });

  it("undo puts a removed block back into its own section after that section was emptied", () => {
    const onChange = vi.fn();
    const initialSections: LessonDraftPreviewProps["sections"] = [
      { placement: "existing_h2", heading: "Tổng quan", blocks: [{ text: "Khối A.", statementIds: ["S1"] }] },
      {
        placement: "existing_h2",
        heading: "Kiến trúc",
        blocks: [
          { text: "Khối B1.", statementIds: ["S2"] },
          { text: "Khối B2.", statementIds: ["S3"] },
        ],
      },
    ];
    const { rerender } = render(<LessonDraftPreview {...makeProps({ onChange, sections: initialSections })} />);

    fireEvent.click(screen.getAllByRole("button", { name: "Tuỳ chọn đoạn" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Bỏ khối" }));
    const afterRemove = onChange.mock.lastCall![0];
    expect(afterRemove.sections.map((s: { heading: string }) => s.heading)).toEqual(["Kiến trúc"]);

    rerender(
      <LessonDraftPreview
        {...makeProps({ onChange, sections: afterRemove.sections, removedBlocks: afterRemove.removedBlocks })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Hoàn tác/ }));

    const afterUndo = onChange.mock.lastCall![0];
    const overview = afterUndo.sections.find((s: { heading: string }) => s.heading === "Tổng quan");
    const arch = afterUndo.sections.find((s: { heading: string }) => s.heading === "Kiến trúc");
    expect(overview).toMatchObject({ placement: "existing_h2", blocks: [{ text: "Khối A." }] });
    expect(arch.blocks).toHaveLength(2);
    expect(afterUndo.removedBlocks).toBe(0);
  });

  it("restoring a skipped statement with no sections left reuses the existing H2 as existing_h2", () => {
    const onChange = vi.fn();
    render(
      <LessonDraftPreview
        {...makeProps({
          onChange,
          sections: [],
          skipped: [{ statementId: "S4", reason: "covered_in_lesson" }],
        })}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /1 ý bỏ qua/i }));
    fireEvent.click(screen.getByRole("button", { name: /1 ý bỏ qua/ }));
    fireEvent.click(screen.getByRole("button", { name: "Khôi phục" }));

    const next = onChange.mock.lastCall![0];
    expect(next.sections).toEqual([
      expect.objectContaining({ placement: "existing_h2", heading: "Tổng quan" }),
    ]);
  });

  it("renders bullet_list, callout, code blocks with source domain chips and edits bullet_list items", () => {
    const onChange = vi.fn();
    render(
      <LessonDraftPreview
        {...makeProps({
          onChange,
          statementSourceById: {
            S1: "vercel.com",
            S2: "github.com",
            S3: "nextjs.org",
          },
          sections: [
            {
              placement: "new_h2",
              heading: "Triển khai",
              blocks: [
                {
                  kind: "bullet_list",
                  text: "- Bước 1\n- Bước 2",
                  items: ["Bước 1", "Bước 2"],
                  statementIds: ["S1", "S2"],
                },
                {
                  kind: "callout",
                  calloutTone: "warning",
                  text: "Cảnh báo caching.",
                  statementIds: ["S3"],
                },
                {
                  kind: "code",
                  language: "bash",
                  text: "yarn next build",
                  statementIds: ["S1"],
                },
              ],
            },
          ],
          originalBlockTextByKey: {
            "S1,S2": "Bước 1\nBước 2",
            S3: "Cảnh báo caching.",
            S1: "yarn next build",
          },
        })}
      />
    );

    expect(screen.getByText(/vercel\.com, github\.com/)).toBeTruthy();
    expect(screen.getByText("Bước 1")).toBeTruthy();
    expect(screen.getByText("Cảnh báo caching.")).toBeTruthy();
    expect(screen.getByText("yarn next build")).toBeTruthy();
    expect(screen.getByText("bash")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: "Tuỳ chọn đoạn" })[0]);
    fireEvent.change(screen.getByLabelText("Sửa đoạn"), {
      target: { value: "Bước 1 mới\nBước 2 mới" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu đoạn" }));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        editedBlocks: 1,
        sections: [
          expect.objectContaining({
            blocks: expect.arrayContaining([
              expect.objectContaining({
                kind: "bullet_list",
                items: ["Bước 1 mới", "Bước 2 mới"],
              }),
            ]),
          }),
        ],
      })
    );
  });

  it("spills restored skipped statement into a continuation section when the last section already has 10 blocks", () => {
    const onChange = vi.fn();
    const tenBlocks = Array.from({ length: 10 }, (_, idx) => ({
      kind: "paragraph" as const,
      subheading: null,
      text: `Đoạn có sẵn ${idx + 1}`,
      statementIds: [`S${idx + 1}`],
    }));

    render(
      <LessonDraftPreview
        {...makeProps({
          onChange,
          sections: [
            {
              placement: "new_h2",
              heading: "Tổng hợp RAG",
              blocks: tenBlocks,
            },
          ],
          skipped: [{ statementId: "S11", reason: "noise" }],
          statementTextById: { S11: "Ý bổ sung từ nguồn thứ 11" },
          rawStatements: [{ id: "S11", text: "Ý bổ sung từ nguồn thứ 11" }],
          originalBlockTextByKey: {},
        })}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /1 ý bỏ qua/ }));
    fireEvent.click(screen.getByRole("button", { name: "Khôi phục" }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0];
    expect(next.sections).toHaveLength(2);
    expect(next.sections[0].blocks).toHaveLength(10);
    expect(next.sections[1]).toEqual(
      expect.objectContaining({
        placement: "new_h2",
        heading: "Tổng hợp RAG (tiếp)",
        blocks: [expect.objectContaining({ text: "Ý bổ sung từ nguồn thứ 11", statementIds: ["S11"] })],
      })
    );
  });
});
