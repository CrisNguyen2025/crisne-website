// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PublicLessonBody } from "@/components/publication/PublicLessonBody";

vi.mock("@/components/theme-provider", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));

const TABLE_HTML =
  '<p>Trước</p><div class="editorial-table-scroll"><table><tbody><tr><th>Users</th></tr>' +
  '<tr><td>100<span data-provenance-ref="r1"><button>1</button></span></td></tr></tbody></table></div>';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function mockWidths(scrollWidth: number, clientWidth: number) {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(scrollWidth);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(clientWidth);
}

describe("ContentExpander", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    // jsdom has no modal dialogs
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("adds no bar when the table fits its column", () => {
    mockWidths(300, 300);
    render(<PublicLessonBody html={TABLE_HTML} />);
    expect(screen.queryByRole("button", { name: "Mở rộng bảng" })).toBeNull();
  });

  it("opens a read-only copy of a cropped table and leaves the Lesson content alone", () => {
    mockWidths(600, 300);
    const { container } = render(<PublicLessonBody html={TABLE_HTML} />);

    const wrapper = container.querySelector(".editorial-table-scroll");
    expect(wrapper?.previousElementSibling?.className).toContain("content-expand-bar");

    fireEvent.click(screen.getByRole("button", { name: "Mở rộng bảng" }));
    const dialog = screen.getByRole("dialog", { name: "Bảng toàn màn hình" });
    expect(dialog.querySelector("td")?.textContent).toBe("100");
    expect(dialog.querySelector("[data-provenance-ref]")).toBeNull();
    expect(wrapper?.querySelector("[data-provenance-ref]")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("puts the bar back when the Lesson content is replaced", async () => {
    mockWidths(600, 300);
    const { container, rerender } = render(<PublicLessonBody html={TABLE_HTML} />);
    rerender(<PublicLessonBody html={`<h2>Mới</h2>${TABLE_HTML}`} />);
    await vi.waitFor(() => {
      expect(screen.getAllByRole("button", { name: "Mở rộng bảng" })).toHaveLength(1);
    });
    expect(container.querySelectorAll(".content-expand-bar")).toHaveLength(1);
  });
});
