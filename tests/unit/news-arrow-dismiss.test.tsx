// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { DOUBLE_ARROW_MS, useNewsFeedShortcuts } from "@/components/news/hooks/useNewsFeedShortcuts";
import { useOverlay } from "@/components/ui/dialog";
import type { NewsItemDto } from "@/lib/news/schemas";

const item = (id: string, reviewStatus = "published", isSaved = false) =>
  ({ id, reviewStatus, isSaved }) as NewsItemDto;
const press = (init: KeyboardEventInit = {}, target: Element | Window = document.body) =>
  fireEvent.keyDown(target, { key: "ArrowDown", ...init });

function setup(overrides: Partial<Parameters<typeof useNewsFeedShortcuts>[0]> = {}) {
  const onDismiss = vi.fn();
  const onArmArrow = vi.fn();
  const onSave = vi.fn();
  const base = {
    isModalOpen: false,
    isReaderOpen: true,
    selectedItem: item("a"),
    busyItemId: null,
    onOpenPaste: vi.fn(),
    onNavigate: vi.fn(),
    onToggleSave: vi.fn(),
    onDismiss,
    onSave,
    onArmArrow,
    ...overrides,
  };
  const hook = renderHook((props) => useNewsFeedShortcuts(props), { initialProps: base });
  return { onDismiss, onSave, onArmArrow, rerender: (next: Partial<typeof base>) => hook.rerender({ ...base, ...next }) };
}

describe("An arrow pressed twice skips or saves the open News item", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("only hints on the first press, leaving it free to scroll, and skips on the second", () => {
    const { onDismiss, onArmArrow } = setup();

    expect(press()).toBe(true); // not prevented: the article scrolls
    expect(onArmArrow).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();

    expect(press()).toBe(false);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss.mock.calls[0][0].id).toBe("a");
  });

  it("needs the second press in time, without another key and on the same item", () => {
    const { onDismiss, rerender } = setup();

    press();
    vi.advanceTimersByTime(DOUBLE_ARROW_MS + 1);
    press();
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: "ArrowUp" });
    press();
    expect(onDismiss).not.toHaveBeenCalled();

    rerender({ selectedItem: item("b") });
    press();
    expect(onDismiss).not.toHaveBeenCalled();
    press();
    expect(onDismiss.mock.calls[0][0].id).toBe("b");
  });

  it("does not count a held key", () => {
    const { onDismiss } = setup();

    press();
    press({ repeat: true });
    press({ repeat: true });

    expect(onDismiss).not.toHaveBeenCalled();
  });

  it.each([
    ["the reader is closed", { isReaderOpen: false }],
    ["a modal is open", { isModalOpen: true }],
    ["the item is already skipped", { selectedItem: item("a", "dismissed") }],
    ["the item is busy", { busyItemId: "a" }],
  ])("does nothing when %s", (_, overrides) => {
    const { onDismiss, onArmArrow } = setup(overrides);

    press();
    press();

    expect(onArmArrow).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("leaves the arrows to menus and text fields", () => {
    document.body.innerHTML = '<div role="menu"><button>x</button></div><input />';
    const { onDismiss } = setup();

    for (const target of [document.querySelector("button")!, document.querySelector("input")!]) {
      press({}, target);
      press({}, target);
    }

    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("saves on Up twice, and never unsaves", () => {
    const { onSave, onDismiss, onArmArrow, rerender } = setup();

    press({ key: "ArrowUp" });
    expect(onArmArrow).toHaveBeenCalledWith("ArrowUp");
    press({ key: "ArrowUp" });
    expect(onSave.mock.calls[0][0].id).toBe("a");

    rerender({ selectedItem: item("b", "published", true) });
    press({ key: "ArrowUp" });
    press({ key: "ArrowUp" });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("does not pair one arrow with the other", () => {
    const { onSave, onDismiss } = setup();

    press();
    press({ key: "ArrowUp" });
    press();

    expect(onSave).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("works in the narrow drawer, whose overlay cancels the arrows to lock the page", () => {
    renderHook(() => useOverlay(true, vi.fn()));
    document.body.innerHTML = '<div data-swipe-drawer="true" aria-modal="true"></div>';
    const { onDismiss, onSave } = setup();

    press();
    press();
    press({ key: "ArrowUp" });
    press({ key: "ArrowUp" });

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
