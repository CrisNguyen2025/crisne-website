// @vitest-environment jsdom
import React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { NewsItemDto } from "@/lib/news/schemas";
import { NewsDecisionBar } from "@/components/news/NewsDecisionBar";

// jsdom has no PointerEvent, so fireEvent.pointer* would drop clientX/clientY/button
if (typeof window.PointerEvent === "undefined") {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
}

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
    title: "Saved Post",
    author: null,
    thumbnailUrl: null,
    tldr: "Tóm tắt.",
    takeaways: ["Ý 1."],
    tags: [],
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
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function renderBar(item: NewsItemDto = makeItem()) {
  const handlers = {
    onToggleSave: vi.fn(),
    onDelete: vi.fn(),
    onSendToLesson: vi.fn(),
    onOpenExternal: vi.fn(),
  };
  render(
    <NewsDecisionBar item={item} externalHref="https://example.com/post" {...handlers} />
  );
  const saveButton = screen.getByRole("button", { name: /Đã lưu/ });
  return { handlers, saveButton };
}

function pressFor(button: HTMLElement, ms: number, move?: { x: number; y: number }) {
  fireEvent.pointerDown(button, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
  if (move) fireEvent.pointerMove(button, { clientX: move.x, clientY: move.y, pointerId: 1 });
  act(() => {
    vi.advanceTimersByTime(ms);
  });
  fireEvent.pointerUp(button, { button: 0, pointerId: 1 });
  fireEvent.click(button);
}

describe("NewsDecisionBar long-press → Lesson shortcut", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it("opens the menu after a 500ms hold without toggling save", () => {
    const { handlers, saveButton } = renderBar();
    pressFor(saveButton, 500);

    expect(screen.getByRole("menu")).toBeTruthy();
    expect(handlers.onToggleSave).not.toHaveBeenCalled();
    expect(saveButton.getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps a short tap as a normal save toggle", () => {
    const { handlers, saveButton } = renderBar();
    pressFor(saveButton, 300);

    expect(screen.queryByRole("menu")).toBeNull();
    expect(handlers.onToggleSave).toHaveBeenCalledTimes(1);
  });

  it("cancels the hold when the finger moves more than 10px", () => {
    const { handlers, saveButton } = renderBar();
    pressFor(saveButton, 600, { x: 30, y: 10 });

    expect(screen.queryByRole("menu")).toBeNull();
    expect(handlers.onToggleSave).toHaveBeenCalledTimes(1);
  });

  it("opens the menu from contextmenu (right click / Menu key) and the next tap still saves", () => {
    const { handlers, saveButton } = renderBar();
    fireEvent.contextMenu(saveButton);
    expect(screen.getByRole("menu")).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(saveButton);

    fireEvent.click(saveButton);
    expect(handlers.onToggleSave).toHaveBeenCalledTimes(1);
  });

  it("sends the item to Lesson from the menu and closes it", () => {
    const { handlers, saveButton } = renderBar();
    pressFor(saveButton, 500);

    fireEvent.click(screen.getByRole("menuitem", { name: /Đưa vào Lesson/ }));
    expect(handlers.onSendToLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "n-1" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("offers the source link as a safe external menu item", () => {
    const { handlers, saveButton } = renderBar();
    pressFor(saveButton, 500);

    const link = screen.getByRole("menuitem", { name: /Mở nguồn gốc/ });
    expect(link.getAttribute("href")).toBe("https://example.com/post");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    fireEvent.click(link);
    expect(handlers.onOpenExternal).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["not ready", { ingestStatus: "processing" as const }],
    ["archived", { archivedAt: "2026-12-01T00:00:00.000Z" }],
  ])("does nothing on hold when the item is %s", (_label, overrides) => {
    const item = makeItem(overrides);
    const handlers = { onToggleSave: vi.fn(), onDelete: vi.fn(), onSendToLesson: vi.fn() };
    render(<NewsDecisionBar item={item} {...handlers} />);
    const button = screen.getAllByRole("button")[0];

    fireEvent.contextMenu(button);
    fireEvent.pointerDown(button, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    act(() => {
      vi.advanceTimersByTime(600);
    });

    expect(screen.queryByRole("menu")).toBeNull();
    expect(button.getAttribute("aria-haspopup")).toBeNull();
  });
});
