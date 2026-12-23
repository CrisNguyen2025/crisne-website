// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { DOUBLE_ARROW_MS, useNewsFeedShortcuts } from "@/components/news/hooks/useNewsFeedShortcuts";
import type { NewsItemDto } from "@/lib/news/schemas";

const item = (id: string, reviewStatus = "published") => ({ id, reviewStatus }) as NewsItemDto;
const press = (init: KeyboardEventInit = {}, target: Element | Window = document.body) =>
  fireEvent.keyDown(target, { key: "ArrowDown", ...init });

function setup(overrides: Partial<Parameters<typeof useNewsFeedShortcuts>[0]> = {}) {
  const onDismiss = vi.fn();
  const onArmDismiss = vi.fn();
  const base = {
    isModalOpen: false,
    isReaderOpen: true,
    selectedItem: item("a"),
    busyItemId: null,
    onOpenPaste: vi.fn(),
    onNavigate: vi.fn(),
    onToggleSave: vi.fn(),
    onDismiss,
    onArmDismiss,
    ...overrides,
  };
  const hook = renderHook((props) => useNewsFeedShortcuts(props), { initialProps: base });
  return { onDismiss, onArmDismiss, rerender: (next: Partial<typeof base>) => hook.rerender({ ...base, ...next }) };
}

describe("Down arrow twice skips the open News item", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("only hints on the first press, leaving it free to scroll, and skips on the second", () => {
    const { onDismiss, onArmDismiss } = setup();

    expect(press()).toBe(true); // not prevented: the article scrolls
    expect(onArmDismiss).toHaveBeenCalledTimes(1);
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
    const { onDismiss, onArmDismiss } = setup(overrides);

    press();
    press();

    expect(onArmDismiss).not.toHaveBeenCalled();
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
});
