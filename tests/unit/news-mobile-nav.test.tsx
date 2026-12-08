// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { ToastProvider } from "@/components/ui/toast";
import { NewsActionsBubble } from "@/components/news/NewsActionsBubble";
import { NewsBottomStatusDock } from "@/components/news/NewsBottomStatusDock";
import { NewsFeedClient } from "@/components/news/NewsFeedClient";

const BASE_COUNTS = {
  total: 25,
  queued: 0,
  processing: 0,
  ready: 20,
  partial: 2,
  failed: 3,
  draft: 0,
  unread: 8,
  saved: 5,
  savedArchived: 11,
  dismissed: 3,
  queue: 2,
  inbox: 6,
  done: 0,
};

class MockPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly pointerType: string;

  constructor(type: string, params: PointerEventInit = {}) {
    super(type, params);
    this.pointerId = params.pointerId ?? 1;
    this.pointerType = params.pointerType ?? "touch";
  }
}

describe("NewsBottomStatusDock & NewsActionsBubble", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("PointerEvent", MockPointerEvent);
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 844 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    cleanup();
  });

  it("renders bottom tab bar with center Thêm link CTA, Đã lưu between Thêm link and rightmost Chờ xử lý", () => {
    const onSelectView = vi.fn();
    const onOpenPaste = vi.fn();
    render(
      <NewsBottomStatusDock
        isInert={false}
        view="saved"
        counts={{ ...BASE_COUNTS, dismissed: 0 }}
        filteredCount={2}
        hasActiveFilter={true}
        onSelectView={onSelectView}
        onOpenPaste={onOpenPaste}
      />
    );

    const nav = screen.getByRole("navigation", { name: "Trạng thái tin" });
    const buttons = within(nav).getAllByRole("button");
    expect(buttons).toHaveLength(5);
    expect(buttons.map((btn) => btn.getAttribute("aria-label"))).toEqual([
      "Lưu trữ (11)",
      "Đã bỏ qua (0)",
      "Thêm link",
      "Đã lưu (2/5)",
      "Chờ xử lý (6)",
    ]);
    expect(within(nav).queryByRole("button", { name: /Tất cả/i })).toBeNull();

    const activeBtn = buttons[3];
    expect(activeBtn.getAttribute("aria-current")).toBe("page");
    expect(activeBtn.textContent).toContain("2/5");
    expect(activeBtn.textContent).toContain("Đã lưu");

    const dismissedBtn = buttons[1];
    expect(dismissedBtn.textContent).toBe("Đã bỏ qua");

    const inboxBtn = buttons[4];
    expect(inboxBtn.getAttribute("aria-current")).toBeNull();
    expect(inboxBtn.textContent).toContain("6");
    expect(inboxBtn.textContent).toContain("Chờ xử lý");

    fireEvent.click(inboxBtn);
    expect(onSelectView).toHaveBeenCalledWith("inbox");

    fireEvent.click(buttons[2]);
    expect(onOpenPaste).toHaveBeenCalledTimes(1);
  });

  it("docks NewsActionsBubble on right edge and ignores mobile address-bar height changes", () => {
    const { container } = render(
      <NewsActionsBubble
        sourcesCount={3}
        activeFilterCount={1}
        isFilterOpen={false}
        isSourcesOpen={false}
        onToggleFilterOpen={vi.fn()}
        onOpenSources={vi.fn()}
      />
    );

    const bubble = container.querySelector("[data-floating-bubble]") as HTMLDivElement;
    expect(bubble.style.right).toBe("12px");
    expect(bubble.style.bottom).toContain("calc(84px");

    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 740 });
    fireEvent(window, new Event("resize"));
    expect(bubble.style.bottom).toContain("calc(84px");
  });

  it("expands vertical action stack on press-and-hold and triggers glided option on pointerup", () => {
    vi.useFakeTimers();
    const onToggleFilterOpen = vi.fn();
    const onOpenSources = vi.fn();

    const { container } = render(
      <NewsActionsBubble
        sourcesCount={4}
        activeFilterCount={2}
        isFilterOpen={false}
        isSourcesOpen={false}
        onToggleFilterOpen={onToggleFilterOpen}
        onOpenSources={onOpenSources}
      />
    );

    const bubble = container.querySelector("[data-floating-bubble]") as HTMLDivElement;
    expect(screen.queryByRole("menu", { name: "Tác vụ nhanh News" })).toBeNull();

    // Press and hold >= 180ms
    fireEvent.pointerDown(bubble, { pointerId: 1, clientX: 350, clientY: 720, button: 0 });
    act(() => {
      vi.advanceTimersByTime(200);
    });

    const menu = screen.getByRole("menu", { name: "Tác vụ nhanh News" });
    expect(menu).toBeTruthy();
    expect(within(menu).queryByRole("menuitem", { name: /Thêm link/i })).toBeNull();

    const rssItem = within(menu).getByRole("menuitem", { name: /RSS & Cron/i });
    vi.spyOn(rssItem, "getBoundingClientRect").mockReturnValue({
      x: 260,
      y: 610,
      left: 260,
      right: 378,
      top: 610,
      bottom: 650,
      width: 118,
      height: 40,
      toJSON: () => ({}),
    });

    // Glide finger over RSS & Cron and release
    fireEvent.pointerMove(bubble, { pointerId: 1, clientX: 320, clientY: 630 });
    fireEvent.pointerUp(bubble, { pointerId: 1, clientX: 320, clientY: 630 });

    expect(onOpenSources).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu", { name: "Tác vụ nhanh News" })).toBeNull();
  });

  it("renders only filter and RSS actions in bubble menu (worker moved to header) and closes on Escape", () => {
    render(
      <NewsActionsBubble
        sourcesCount={2}
        activeFilterCount={0}
        isFilterOpen={false}
        isSourcesOpen={false}
        onToggleFilterOpen={vi.fn()}
        onOpenSources={vi.fn()}
      />
    );

    const trigger = screen.getByRole("button", { name: "Công cụ News" });
    fireEvent.click(trigger);

    const menu = screen.getByRole("menu", { name: "Tác vụ nhanh News" });
    expect(within(menu).getByRole("menuitem", { name: /Bộ lọc/i })).toBeTruthy();
    expect(within(menu).getByRole("menuitem", { name: /RSS & Cron/i })).toBeTruthy();
    expect(within(menu).queryByRole("menuitem", { name: /worker/i })).toBeNull();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Tác vụ nhanh News" })).toBeNull();
  });

  it("flips action stack downward when bubble is docked near top edge", () => {
    window.localStorage.setItem(
      "crisne:news-actions-bubble-pos",
      JSON.stringify({ side: "left", edge: "top", offsetY: 64 })
    );

    const { container } = render(
      <NewsActionsBubble
        sourcesCount={1}
        activeFilterCount={0}
        isFilterOpen={false}
        isSourcesOpen={false}
        onToggleFilterOpen={vi.fn()}
        onOpenSources={vi.fn()}
      />
    );

    const bubble = container.querySelector("[data-floating-bubble]") as HTMLDivElement;
    vi.spyOn(bubble, "getBoundingClientRect").mockReturnValue({
      x: 12,
      y: 64,
      left: 12,
      right: 120,
      top: 64,
      bottom: 108,
      width: 108,
      height: 44,
      toJSON: () => ({}),
    });

    fireEvent.click(screen.getByRole("button", { name: "Công cụ News" }));
    const menu = screen.getByRole("menu", { name: "Tác vụ nhanh News" });
    expect(menu.className).toContain("top-full");
    expect(menu.className).toContain("left-0");
  });

  it("integrates bottom status dock (+ Thêm link center) and actions bubble inside NewsFeedClient", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [], counts: BASE_COUNTS, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
            initialWorkerHealth={{ configured: true, status: "ok" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const bottomDock = screen.getByRole("navigation", { name: "Trạng thái tin" });
    expect(within(bottomDock).getByRole("button", { name: "Chờ xử lý (6)" }).getAttribute("aria-current")).toBe("page");

    fireEvent.click(within(bottomDock).getByRole("button", { name: "Thêm link" }));
    expect(await screen.findByLabelText("Danh sách URL")).toBeTruthy();
  });
});
