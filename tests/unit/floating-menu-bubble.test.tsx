// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { FloatingMenuBubble } from "@/components/ui/floating-menu-bubble";

describe("FloatingMenuBubble", () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 844 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it("docks via bottom CSS offset and does not shift when address-bar height changes", () => {
    const { container } = render(<FloatingMenuBubble onOpen={vi.fn()} />);
    const bubble = container.querySelector("[data-floating-bubble]") as HTMLDivElement;

    expect(bubble.style.left).toBe("12px");
    expect(bubble.style.bottom).toContain("calc(96px");
    expect(bubble.style.top).toBe("auto");
    expect(bubble.style.opacity).toBe("1");

    // Simulate mobile browser URL-bar collapse/expand during vertical content scroll
    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 920 });
    fireEvent(window, new Event("resize"));
    expect(bubble.style.bottom).toContain("calc(96px");

    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 740 });
    fireEvent(window, new Event("resize"));
    expect(bubble.style.bottom).toContain("calc(96px");
  });

  it("migrates legacy yRatio localStorage once and anchors without jumping on resize", () => {
    window.localStorage.setItem(
      "crisne:lesson-menu-bubble-pos",
      JSON.stringify({ side: "right", yRatio: 0.25 })
    );

    const { container } = render(<FloatingMenuBubble onOpen={vi.fn()} />);
    const bubble = container.querySelector("[data-floating-bubble]") as HTMLDivElement;

    expect(bubble.style.right).toBe("12px");
    expect(bubble.style.bottom).toBe("auto");
    const initialTop = bubble.style.top;
    expect(initialTop).toMatch(/^calc\(\d+px \+/);

    const saved = JSON.parse(
      window.localStorage.getItem("crisne:lesson-menu-bubble-pos") || "{}"
    ) as { edge?: string; offsetY?: number; side?: string };
    expect(saved.side).toBe("right");
    expect(saved.edge).toBe("top");
    expect(typeof saved.offsetY).toBe("number");

    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 920 });
    fireEvent(window, new Event("resize"));
    expect(bubble.style.top).toBe(initialTop);
  });

  it("clamps offsetY only when viewport shrinks below stored offset", () => {
    window.localStorage.setItem(
      "crisne:lesson-menu-bubble-pos",
      JSON.stringify({ side: "left", edge: "bottom", offsetY: 320 })
    );

    const { container } = render(<FloatingMenuBubble onOpen={vi.fn()} />);
    const bubble = container.querySelector("[data-floating-bubble]") as HTMLDivElement;
    expect(bubble.style.bottom).toContain("calc(320px");

    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 300 });
    fireEvent(window, new Event("resize"));
    expect(bubble.style.bottom).toContain("calc(240px");
  });

  it("invokes onOpen on tap and renders nothing when visible is false", () => {
    const onOpen = vi.fn();
    const { container, rerender } = render(<FloatingMenuBubble onOpen={onOpen} />);
    const btn = container.querySelector("button") as HTMLButtonElement;
    fireEvent.click(btn);
    expect(onOpen).toHaveBeenCalledTimes(1);

    rerender(<FloatingMenuBubble onOpen={onOpen} visible={false} />);
    expect(container.querySelector("[data-floating-bubble]")).toBeNull();
  });
});
