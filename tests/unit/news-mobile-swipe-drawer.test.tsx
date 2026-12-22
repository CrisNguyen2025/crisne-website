// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { MobileNewsDrawer } from "@/components/news/MobileNewsDrawer";
import { NewsFeedClient } from "@/components/news/NewsFeedClient";
import { ToastProvider } from "@/components/ui/toast";
import { useSwipeDrawer } from "@/hooks/use-swipe-drawer";
import { markThumbLoaded, resetThumbnailCacheForTest } from "@/lib/news/thumbnail-cache";
import type { NewsItemDto } from "@/lib/news/schemas";
import * as newsService from "@/logic/news/newsService";

function createTouchEvent(
  type: string,
  clientX: number,
  clientY: number,
  target: EventTarget
): Event {
  const touch = { clientX, clientY, identifier: 1, target } as unknown as Touch;
  const event = new Event(type, { bubbles: true, cancelable: true });
  return Object.assign(event, {
    touches: type === "touchend" || type === "touchcancel" ? [] : [touch],
    changedTouches: [touch],
  });
}

function makeItem(overrides: Partial<NewsItemDto> = {}): NewsItemDto {
  return {
    id: "news-1",
    slug: null,
    sourceUrl: "https://youtube.com/watch?v=abc",
    canonicalUrl: "https://youtube.com/watch?v=abc",
    domain: "youtube.com",
    platform: "youtube",
    origin: "share",
    sourceId: null,
    title: "Bài đọc mobile swipe drawer",
    author: "Cris",
    thumbnailUrl: null,
    tldr: "Tóm tắt ngắn gọn cho giao diện đọc trên điện thoại.",
    takeaways: ["Vuốt sang phải để đóng bài."],
    tags: ["mobile", "ux"],
    personalNote: null,
    ingestStatus: "ready",
    reviewStatus: "published",
    readState: "unread",
    isSaved: false,
    extractionMethod: "captions",
    extractionError: null,
    possibleDuplicateOfId: null,
    publishedAt: "2026-11-22T07:00:00.000Z",
    dismissedAt: null,
    archivedAt: null,
    compactSummary: null,
    createdAt: "2026-11-22T07:00:00.000Z",
    updatedAt: "2026-11-22T07:00:00.000Z",
    ...overrides,
  };
}

function mockMobileViewport() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  );
}

describe("useSwipeDrawer", () => {
  let panel: HTMLDivElement;
  let scrim: HTMLDivElement;
  let panelRef: { current: HTMLDivElement | null };
  let scrimRef: { current: HTMLDivElement | null };

  beforeEach(() => {
    mockMobileViewport();
    panel = document.createElement("div");
    scrim = document.createElement("div");
    document.body.appendChild(scrim);
    document.body.appendChild(panel);

    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue({
      width: 375,
      height: 812,
      top: 0,
      left: 0,
      bottom: 812,
      right: 375,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    panelRef = { current: panel };
    scrimRef = { current: scrim };
  });

  afterEach(() => {
    vi.useRealTimers();
    panel.remove();
    scrim.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("tracks horizontal right drag on panel transform and scrim opacity", () => {
    const onSwipeClose = vi.fn();
    renderHook(() => useSwipeDrawer(panelRef, scrimRef, true, onSwipeClose));

    panel.dispatchEvent(createTouchEvent("touchstart", 10, 120, panel));
    panel.dispatchEvent(createTouchEvent("touchmove", 100, 120, panel));

    expect(panel.style.transform).toBe("translateX(84px)");
    const opacity = parseFloat(scrim.style.opacity);
    expect(opacity).toBeCloseTo(1 - 84 / 375, 3);
  });

  it("snaps back on short slow release and clears inline transform after snap settles", () => {
    vi.useFakeTimers();
    const onSwipeClose = vi.fn();
    renderHook(() => useSwipeDrawer(panelRef, scrimRef, true, onSwipeClose));

    panel.dispatchEvent(createTouchEvent("touchstart", 10, 120, panel));
    panel.dispatchEvent(createTouchEvent("touchmove", 50, 120, panel));
    panel.dispatchEvent(createTouchEvent("touchend", 50, 120, panel));

    expect(panel.style.transform).toBe("translateX(0px)");
    expect(scrim.style.opacity).toBe("1");
    expect(onSwipeClose).not.toHaveBeenCalled();

    vi.advanceTimersByTime(250);
    expect(panel.style.transform).toBe("");
    expect(scrim.style.opacity).toBe("");
  });

  it("slides out and triggers close when dragged past 22% width or along a natural diagonal thumb arc", () => {
    const onSwipeClose = vi.fn();
    renderHook(() => useSwipeDrawer(panelRef, scrimRef, true, onSwipeClose));

    // Natural diagonal thumb swipe (~35°): dx=32, dy=22 still commits drag
    panel.dispatchEvent(createTouchEvent("touchstart", 10, 120, panel));
    panel.dispatchEvent(createTouchEvent("touchmove", 42, 142, panel));
    expect(panel.style.transform).toBe("translateX(26px)");
    panel.dispatchEvent(createTouchEvent("touchmove", 110, 150, panel));
    panel.dispatchEvent(createTouchEvent("touchend", 110, 150, panel));

    expect(panel.style.transform).toBe("translateX(100%)");
    expect(scrim.style.opacity).toBe("0");
    expect(onSwipeClose).toHaveBeenCalledTimes(1);
  });

  it("snaps back when user flicks back toward open even past 22% width", () => {
    const onSwipeClose = vi.fn();
    renderHook(() => useSwipeDrawer(panelRef, scrimRef, true, onSwipeClose));

    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    panel.dispatchEvent(createTouchEvent("touchstart", 10, 120, panel));
    now += 20;
    panel.dispatchEvent(createTouchEvent("touchmove", 160, 120, panel));
    now += 20;
    panel.dispatchEvent(createTouchEvent("touchmove", 130, 120, panel));
    panel.dispatchEvent(createTouchEvent("touchend", 130, 120, panel));

    expect(panel.style.transform).toBe("translateX(0px)");
    expect(onSwipeClose).not.toHaveBeenCalled();
  });

  it("triggers close on quick flick even below 30% width", () => {
    const onSwipeClose = vi.fn();
    renderHook(() => useSwipeDrawer(panelRef, scrimRef, true, onSwipeClose));

    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    panel.dispatchEvent(createTouchEvent("touchstart", 10, 120, panel));
    now += 30;
    panel.dispatchEvent(createTouchEvent("touchmove", 70, 120, panel));
    panel.dispatchEvent(createTouchEvent("touchend", 70, 120, panel));

    expect(panel.style.transform).toBe("translateX(100%)");
    expect(onSwipeClose).toHaveBeenCalledTimes(1);
  });

  it("ignores swipe starts in form inputs, no-swipe zones, horizontal scrollers, and vertical scrolls", () => {
    const onSwipeClose = vi.fn();
    renderHook(() => useSwipeDrawer(panelRef, scrimRef, true, onSwipeClose));

    const textarea = document.createElement("textarea");
    panel.appendChild(textarea);
    textarea.dispatchEvent(createTouchEvent("touchstart", 10, 100, textarea));
    textarea.dispatchEvent(createTouchEvent("touchmove", 140, 100, textarea));
    expect(panel.style.transform).toBe("");

    const lockedZone = document.createElement("div");
    lockedZone.setAttribute("data-no-swipe", "true");
    panel.appendChild(lockedZone);
    lockedZone.dispatchEvent(createTouchEvent("touchstart", 10, 100, lockedZone));
    lockedZone.dispatchEvent(createTouchEvent("touchmove", 140, 100, lockedZone));
    expect(panel.style.transform).toBe("");

    const scroller = document.createElement("pre");
    scroller.style.overflowX = "auto";
    Object.defineProperty(scroller, "scrollWidth", { value: 600 });
    Object.defineProperty(scroller, "clientWidth", { value: 300 });
    panel.appendChild(scroller);
    scroller.dispatchEvent(createTouchEvent("touchstart", 10, 100, scroller));
    scroller.dispatchEvent(createTouchEvent("touchmove", 140, 100, scroller));
    expect(panel.style.transform).toBe("");

    panel.dispatchEvent(createTouchEvent("touchstart", 100, 100, panel));
    panel.dispatchEvent(createTouchEvent("touchmove", 115, 160, panel));
    expect(panel.style.transform).toBe("");
    expect(onSwipeClose).not.toHaveBeenCalled();
  });
});

describe("MobileNewsDrawer & NewsFeedClient mobile swipe UX", () => {
  beforeEach(() => {
    resetThumbnailCacheForTest();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetThumbnailCacheForTest();
  });

  it("keeps drawer content mounted during exit animation and drops dialog role right away", () => {
    vi.useFakeTimers();
    mockMobileViewport();
    const item = makeItem();
    const onClose = vi.fn();

    const { rerender } = render(
      <MobileNewsDrawer open={true} item={item} label={(row) => row.title} onClose={onClose}>
        {(row) => <article>{row.title}</article>}
      </MobileNewsDrawer>
    );

    const dialog = screen.getByRole("dialog", { name: item.title });
    expect(dialog.className).toContain("touch-pan-y");
    expect(dialog.className).toContain("roadmap-theme");
    expect(dialog.parentElement?.className).not.toContain("roadmap-theme");
    expect(screen.getByText(item.title)).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <MobileNewsDrawer open={false} item={item} label={(row) => row.title} onClose={onClose}>
        {(row) => <article>{row.title}</article>}
      </MobileNewsDrawer>
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(item.title)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(240);
    });

    expect(screen.queryByText(item.title)).toBeNull();
  });

  it("opens News post in a swipe-to-close drawer on mobile and preserves list scroll position", () => {
    vi.useFakeTimers();
    mockMobileViewport();

    const first = makeItem({ id: "news-1", title: "Bài mở bằng drawer" });
    const second = makeItem({ id: "news-2", title: "Bài thứ hai trong danh sách" });
    const counts = {
      total: 2,
      queued: 0,
      processing: 0,
      ready: 2,
      partial: 0,
      failed: 0,
      draft: 0,
      unread: 2,
      saved: 0,
      savedArchived: 0,
      dismissed: 0,
      queue: 0,
      inbox: 2,
      done: 0,
    };

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [first, second],
              counts,
              tags: [],
              duplicateTitles: {},
              hasMore: false,
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const listSection = screen.getByLabelText("Danh sách tin");
    const scroller = listSection.querySelector("div.overflow-y-auto") as HTMLElement;
    expect(scroller).toBeTruthy();
    scroller.scrollTop = 260;

    fireEvent.click(screen.getByRole("button", { name: first.title }));

    const dialog = screen.getByRole("dialog", { name: first.title });
    expect(dialog).toBeTruthy();
    expect(listSection.getAttribute("aria-hidden")).toBe("true");
    expect(listSection.hasAttribute("inert")).toBe(true);
    expect(scroller.scrollTop).toBe(260);

    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      width: 390,
      height: 844,
      top: 0,
      left: 0,
      bottom: 844,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    act(() => {
      dialog.dispatchEvent(createTouchEvent("touchstart", 12, 200, dialog));
      dialog.dispatchEvent(createTouchEvent("touchmove", 190, 204, dialog));
      dialog.dispatchEvent(createTouchEvent("touchend", 190, 204, dialog));
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(listSection.getAttribute("aria-hidden")).toBeNull();
    expect(listSection.hasAttribute("inert")).toBe(false);
    expect(scroller.scrollTop).toBe(260);

    act(() => {
      vi.advanceTimersByTime(240);
    });

    expect(screen.queryByRole("button", { name: "Danh sách" })).toBeNull();
  });

  it("pages the open drawer with Left/Right and leaves the keys alone when the drawer is closed, typing, in a menu, or under a dialog", () => {
    mockMobileViewport();
    const items = [1, 2, 3].map((n) => makeItem({ id: `news-${n}`, title: `Bài số ${n}` }));
    const counts = {
      total: 3,
      queued: 0,
      processing: 0,
      ready: 3,
      partial: 0,
      failed: 0,
      draft: 0,
      unread: 3,
      saved: 0,
      savedArchived: 0,
      dismissed: 0,
      queue: 0,
      inbox: 3,
      done: 0,
    };
    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items, counts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );
    const expectOpen = (title: string) =>
      expect(screen.getByRole("dialog", { name: title })).toBeTruthy();

    // fireEvent returns false when the handler called preventDefault
    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Bài số 1" }));
    expectOpen("Bài số 1");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expectOpen("Bài số 1");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expectOpen("Bài số 2");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expectOpen("Bài số 3");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expectOpen("Bài số 2");

    fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true });
    fireEvent.keyDown(window, { key: "ArrowRight", altKey: true });
    expectOpen("Bài số 2");

    const drawer = screen.getByRole("dialog", { name: "Bài số 2" });
    const input = document.createElement("input");
    drawer.appendChild(input);
    fireEvent.keyDown(input, { key: "ArrowRight" });
    expectOpen("Bài số 2");
    input.remove();

    fireEvent.click(screen.getByRole("button", { name: "Thao tác khác" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowRight" });
    expectOpen("Bài số 2");

    const modal = document.createElement("div");
    modal.setAttribute("aria-modal", "true");
    document.body.appendChild(modal);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    modal.remove();
    expectOpen("Bài số 2");
  });

  it("renders News heading, opens drawer on first animation frame without re-running stable children, and avoids layout reads during drag", () => {
    mockMobileViewport();
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });

    const item = makeItem({ id: "news-fast", title: "Bài mở mượt" });
    const renderChild = vi.fn((row: NewsItemDto) => <article>{row.title}</article>);

    render(
      <MobileNewsDrawer open={true} item={item} label={(row) => row.title} onClose={vi.fn()}>
        {renderChild}
      </MobileNewsDrawer>
    );

    const dialog = screen.getByRole("dialog", { name: item.title });
    expect(dialog.className).toContain("translate-x-full");
    expect(renderChild).toHaveBeenCalledTimes(1);

    // Single animation frame flips the panel open without re-rendering memoized children
    expect(rafQueue).toHaveLength(1);
    act(() => {
      rafQueue.shift()?.(16);
    });
    expect(dialog.className).toContain("translate-x-0");
    expect(renderChild).toHaveBeenCalledTimes(1);

    const rectSpy = vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      width: 390,
      height: 844,
      top: 0,
      left: 0,
      bottom: 844,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    dialog.dispatchEvent(createTouchEvent("touchstart", 10, 200, dialog));
    expect(rectSpy).toHaveBeenCalledTimes(1);
    dialog.dispatchEvent(createTouchEvent("touchmove", 60, 200, dialog));
    dialog.dispatchEvent(createTouchEvent("touchmove", 110, 200, dialog));
    dialog.dispatchEvent(createTouchEvent("touchmove", 160, 200, dialog));
    // Cached panel width: zero extra getBoundingClientRect calls across multiple touchmove frames
    expect(rectSpy).toHaveBeenCalledTimes(1);
  });

  it("uses News as the page heading instead of Feed Ingestion", () => {
    mockMobileViewport();
    const counts = {
      total: 0,
      queued: 0,
      processing: 0,
      ready: 0,
      partial: 0,
      failed: 0,
      draft: 0,
      unread: 0,
      saved: 0,
      savedArchived: 0,
      dismissed: 0,
      queue: 0,
      inbox: 0,
      done: 0,
    };

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [], counts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    expect(screen.getByRole("heading", { level: 1, name: "News" })).toBeTruthy();
    expect(screen.queryByText("Feed Ingestion")).toBeNull();
  });

  it("wraps long unbroken TikTok photo URLs during generation without overflowing cards or reader, and keeps Tag below content on desktop", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );

    const pendingTikTok = makeItem({
      id: "tiktok-photo-1",
      domain: "tiktok.com",
      platform: "tiktok",
      title: "https://tiktok.com/@trihuynh.dev2026/photo/7711062589299641621",
      sourceUrl: "https://tiktok.com/@trihuynh.dev2026/photo/7711062589299641621",
      canonicalUrl: "https://tiktok.com/@trihuynh.dev2026/photo/7711062589299641621",
      ingestStatus: "processing",
      tldr: null,
      takeaways: [],
      tags: ["tiktok"],
    });
    const counts = {
      total: 1,
      queued: 0,
      processing: 1,
      ready: 0,
      partial: 0,
      failed: 0,
      draft: 0,
      unread: 1,
      saved: 0,
      savedArchived: 0,
      dismissed: 0,
      queue: 1,
      inbox: 1,
      done: 0,
    };

    const { container } = render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [pendingTikTok], counts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const card = container.querySelector('[data-news-card-id="tiktok-photo-1"]') as HTMLElement;
    expect(card.className).toContain("overflow-hidden");
    const cardButton = card.querySelector("h2 button") as HTMLButtonElement;
    const cardTitle = cardButton.querySelector("span") ?? cardButton;
    expect(cardTitle.className).toContain("break-all");
    expect(cardButton.textContent).toBe("tiktok.com/@trihuynh.dev2026/photo/7711062589299641621");

    const readerHeading = screen.getByRole("heading", {
      level: 1,
      name: "tiktok.com/@trihuynh.dev2026/photo/7711062589299641621",
    });
    expect(readerHeading.className).toContain("break-all");
    expect(readerHeading.className).toContain("[overflow-wrap:anywhere]");

    // Tag section sits below the post content even on desktop (no side column)
    const tagAside = screen.getByLabelText("Tag");
    expect(tagAside.className).toContain("border-t");
    expect(tagAside.className).not.toContain("@2xl:border-l");
  });

  it("swipes right-to-left on mobile reader to dismiss and advance, while left-to-right anywhere closes the drawer", async () => {
    mockMobileViewport();

    const first = makeItem({ id: "tinder-1", title: "Bài Tinder 1" });
    const second = makeItem({ id: "tinder-2", title: "Bài Tinder 2" });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 2, done: 0,
    };

    const updateSpy = vi
      .spyOn(newsService, "updateNewsItem")
      .mockResolvedValue({ item: { ...first, reviewStatus: "dismissed", isSaved: false } });
    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [second],
      counts: { ...counts, total: 1, ready: 1, unread: 1, dismissed: 1, inbox: 1, done: 1 },
      tags: [],
      duplicateTitles: {},
      hasMore: false,
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [first, second], counts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole("button", { name: first.title }));
    const dialog = screen.getByRole("dialog", { name: first.title });
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      width: 390,
      height: 844,
      top: 0,
      left: 0,
      bottom: 844,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    const card = dialog.querySelector("article") as HTMLElement;
    const scrollBody = card.querySelector(".news-reader-scroll-body") as HTMLElement;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
      width: 390,
      height: 844,
      top: 0,
      left: 0,
      bottom: 844,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    // Swipe right-to-left (dx < 0) slides only inner scroll body while keeping the card frame static
    act(() => {
      card.dispatchEvent(createTouchEvent("touchstart", 280, 300, card));
      card.dispatchEvent(createTouchEvent("touchmove", 130, 306, card));
    });
    expect(card.style.transform).toBe("");
    expect(scrollBody.style.transform).toContain("translate3d(-");
    expect(scrollBody.style.transform).not.toContain("rotate(");

    act(() => {
      card.dispatchEvent(createTouchEvent("touchend", 130, 306, card));
    });

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("tinder-1", {
        reviewStatus: "dismissed",
        isSaved: false,
      });
    });

    const nextDialog = await screen.findByRole("dialog", { name: second.title });
    expect(nextDialog).toBeTruthy();

    // Swiping left-to-right anywhere (x = 140 -> 320) closes the drawer without dismissing `second`
    vi.spyOn(nextDialog, "getBoundingClientRect").mockReturnValue({
      width: 390,
      height: 844,
      top: 0,
      left: 0,
      bottom: 844,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    act(() => {
      nextDialog.dispatchEvent(createTouchEvent("touchstart", 140, 300, nextDialog));
      nextDialog.dispatchEvent(createTouchEvent("touchmove", 320, 304, nextDialog));
      nextDialog.dispatchEvent(createTouchEvent("touchend", 320, 304, nextDialog));
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it("keeps outer drawer frame static during left-swipe dismiss, shows top shimmer and delayed status, advances silently to next post, and shows toast only on error", async () => {
    mockMobileViewport();

    const first = makeItem({ id: "tinder-flow-1", title: "Bài Flow 1" });
    const second = makeItem({
      id: "tinder-flow-2",
      title: "Bài Flow 2",
      thumbnailUrl: "https://example.com/next-cover.jpg",
      tldr: "Tóm tắt bài kế tiếp trong queue.",
      takeaways: ["Ý chính prefetch 1", "Ý chính prefetch 2"],
    });
    const preloadedSrcs: string[] = [];
    const OrigImage = window.Image;
    class MockImage {
      set src(value: string) {
        preloadedSrcs.push(value);
      }
    }
    vi.stubGlobal("Image", MockImage);
    try {
      const counts = {
        total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
        draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 2, done: 0,
      };

      let resolveFirst!: (value: { item: NewsItemDto }) => void;
      const firstPending = new Promise<{ item: NewsItemDto }>((resolve) => {
        resolveFirst = resolve;
      });
      let rejectSecond!: (reason?: unknown) => void;
      const secondPending = new Promise<{ item: NewsItemDto }>((_, reject) => {
        rejectSecond = reject;
      });

      const updateSpy = vi
        .spyOn(newsService, "updateNewsItem")
        .mockReturnValueOnce(firstPending)
        .mockReturnValueOnce(secondPending);
      vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
        items: [second],
        counts: { ...counts, total: 1, ready: 1, unread: 1, dismissed: 1, inbox: 1, done: 1 },
        tags: [],
        duplicateTitles: {},
        hasMore: false,
      });

      render(
        <NuqsTestingAdapter hasMemory>
          <ToastProvider>
            <NewsFeedClient
              initialData={{ items: [first, second], counts, tags: [], duplicateTitles: {}, hasMore: false }}
              initialParams={{ view: "inbox", sort: "latest" }}
            />
          </ToastProvider>
        </NuqsTestingAdapter>
      );

      fireEvent.click(screen.getByRole("button", { name: first.title }));
      const firstDialog = screen.getByRole("dialog", { name: first.title });
      expect(firstDialog.className).toContain("bg-background");
      expect(firstDialog.className).not.toContain("bg-muted/90");
      expect(firstDialog.querySelector('[data-reader-preview="true"]')).toBeNull();
      expect(firstDialog.textContent).toContain("Bỏ qua");
      expect(firstDialog.textContent).toContain("Thả để bỏ qua");
      expect(firstDialog.querySelector(".tinder-center-scrim")).toBeTruthy();
      expect(preloadedSrcs).toContain("https://example.com/next-cover.jpg");

      const mockRect = {
        width: 390, height: 844, top: 0, left: 0, bottom: 844, right: 390, x: 0, y: 0, toJSON: () => {},
      };
      vi.spyOn(firstDialog, "getBoundingClientRect").mockReturnValue(mockRect);
      const firstCard = firstDialog.querySelector("article") as HTMLElement;
      const firstBody = firstCard.querySelector(".news-reader-scroll-body") as HTMLElement;
      vi.spyOn(firstCard, "getBoundingClientRect").mockReturnValue(mockRect);

      // Drag across early threshold (15% of 390 = 58.5px; 280 -> 208 moves 72px total / 64px drag)
      act(() => {
        firstCard.dispatchEvent(createTouchEvent("touchstart", 280, 300, firstCard));
        firstCard.dispatchEvent(createTouchEvent("touchmove", 208, 304, firstCard));
      });
      expect(firstCard.dataset.tinderReady).toBe("true");
      expect(firstCard.style.transform).toBe("");
      expect(firstBody.style.transform).toContain("translate3d(-");

      act(() => {
        firstCard.dispatchEvent(createTouchEvent("touchend", 208, 304, firstCard));
      });

      // Immediately enters static-frame dismissing state: top shimmer hairline + dimmed-shifted inner body, no card rotation
      expect(firstCard.getAttribute("data-dismiss-stage")).toBe("dismissing");
      expect(firstCard.querySelector(".news-dismiss-hairline")).toBeTruthy();
      expect(firstBody.style.transform).toBe("");

      // Mobile drawer hides bottom Save/Delete action bar in favor of swipe gestures
      expect(screen.queryByRole("button", { name: "Lưu" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Xoá" })).toBeNull();

      // While API is pending past delay: shows floating status pill & stays pinned on `first`
      const loadingText = await screen.findByText("Đang bỏ qua...");
      expect(loadingText.closest('[role="status"]')).toBeTruthy();
      expect(screen.getByRole("dialog", { name: first.title })).toBeTruthy();
      expect(screen.queryByRole("dialog", { name: second.title })).toBeNull();

      // Resolve dismiss: exits inner body cleanly, advances inside the same drawer to `second` with NO success toast
      await act(async () => {
        resolveFirst({ item: { ...first, reviewStatus: "dismissed", isSaved: false } });
      });

      const secondDialog = await screen.findByRole(
        "dialog",
        { name: second.title },
        { timeout: 2000 }
      );
      expect(secondDialog).toBeTruthy();
      const secondCard = secondDialog.querySelector("article") as HTMLElement;
      expect(secondCard.getAttribute("data-dismiss-enter")).toBe("true");
      // The swipe hook sets this in an effect, which can run after the dialog is found
      await waitFor(() => expect(secondCard.dataset.tinderReady).toBe("false"));
      expect(Number(secondCard.style.getPropertyValue("--tinder-p"))).toBe(0);
      expect(screen.queryByText("Đã bỏ qua bài")).toBeNull();

      // Swipe final card and fail the request -> error toast appears, stage resets, and card stays open
      vi.spyOn(secondDialog, "getBoundingClientRect").mockReturnValue(mockRect);
      vi.spyOn(secondCard, "getBoundingClientRect").mockReturnValue(mockRect);

      act(() => {
        secondCard.dispatchEvent(createTouchEvent("touchstart", 280, 300, secondCard));
        secondCard.dispatchEvent(createTouchEvent("touchmove", 130, 304, secondCard));
        secondCard.dispatchEvent(createTouchEvent("touchend", 130, 304, secondCard));
      });

      expect((await screen.findByText("Đang bỏ qua...")).closest('[role="status"]')).toBeTruthy();
      expect(updateSpy).toHaveBeenCalledTimes(2);

      await act(async () => {
        rejectSecond(new Error("Mất kết nối máy chủ"));
      });

      expect(await screen.findByText("Mất kết nối máy chủ")).toBeTruthy();
      expect(screen.getByRole("dialog", { name: second.title })).toBeTruthy();
      expect(secondCard.getAttribute("data-dismiss-stage")).toBeNull();
      expect(screen.queryByText("Đang bỏ qua...")).toBeNull();
    } finally {
      vi.stubGlobal("Image", OrigImage);
    }
  });

  it("avoids spinner flash on fast dismisses, advances forward from middle item instead of jumping back, and ignores shallow drags", async () => {
    mockMobileViewport();

    const first = makeItem({ id: "fast-1", title: "Bài Fast 1" });
    const second = makeItem({ id: "fast-2", title: "Bài Fast 2" });
    const third = makeItem({ id: "fast-3", title: "Bài Fast 3" });
    const counts = {
      total: 3, queued: 0, processing: 0, ready: 3, partial: 0, failed: 0,
      draft: 0, unread: 3, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 3, done: 0,
    };

    const updateSpy = vi
      .spyOn(newsService, "updateNewsItem")
      .mockResolvedValue({ item: { ...second, reviewStatus: "dismissed", isSaved: false } });
    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [first, third],
      counts: { ...counts, total: 2, ready: 2, unread: 2, dismissed: 1, inbox: 2, done: 1 },
      tags: [],
      duplicateTitles: {},
      hasMore: false,
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [first, second, third], counts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    // Open the middle item `second`
    fireEvent.click(screen.getByRole("button", { name: second.title }));
    const dialog = screen.getByRole("dialog", { name: second.title });
    const mockRect = {
      width: 390, height: 844, top: 0, left: 0, bottom: 844, right: 390, x: 0, y: 0, toJSON: () => {},
    };
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue(mockRect);
    const card = dialog.querySelector("article") as HTMLElement;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(mockRect);

    // Shallow drag (36px < 15% threshold) keeps ready=false and snaps back without calling API
    act(() => {
      card.dispatchEvent(createTouchEvent("touchstart", 280, 300, card));
      card.dispatchEvent(createTouchEvent("touchmove", 244, 302, card));
    });
    expect(card.dataset.tinderReady).toBe("false");
    act(() => {
      card.dispatchEvent(createTouchEvent("touchend", 244, 302, card));
    });
    expect(updateSpy).not.toHaveBeenCalled();

    // Past 15% threshold (280 -> 208 = 72px) with fast API: no spinner flash while transitioning
    act(() => {
      card.dispatchEvent(createTouchEvent("touchstart", 280, 300, card));
      card.dispatchEvent(createTouchEvent("touchmove", 208, 304, card));
    });
    expect(card.dataset.tinderReady).toBe("true");

    act(() => {
      card.dispatchEvent(createTouchEvent("touchend", 208, 304, card));
    });
    expect(screen.queryByText("Đang bỏ qua...")).toBeNull();

    // Must advance forward to `third`, NOT fall back to `first`
    const thirdDialog = await screen.findByRole("dialog", { name: third.title }, { timeout: 5000 });
    const thirdCard = thirdDialog.querySelector("article") as HTMLElement;
    expect(thirdCard.getAttribute("data-dismiss-enter")).toBe("true");
    expect(thirdCard.dataset.tinderReady).toBe("false");
    expect(Number(thirdCard.style.getPropertyValue("--tinder-p"))).toBe(0);
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it("hides Save/Delete actions on mobile drawer and advances to next news on TikTok pull-up only when scrolled to bottom", async () => {
    mockMobileViewport();

    const first = makeItem({ id: "tiktok-1", title: "Bài TikTok 1" });
    const second = makeItem({ id: "tiktok-2", title: "Bài TikTok 2" });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 2, done: 0,
    };

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [first, second], counts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole("button", { name: first.title }));
    const firstDialog = screen.getByRole("dialog", { name: first.title });
    expect(screen.queryByRole("button", { name: "Lưu" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Xoá" })).toBeNull();
    expect(firstDialog.querySelector("[data-pull-next-cue]")).toBeNull();

    const scrollBody = firstDialog.querySelector(".news-reader-scroll-body") as HTMLElement;
    const nextSheet = firstDialog.querySelector('[data-pull-next-sheet="true"]') as HTMLElement;
    expect(scrollBody).toBeTruthy();
    expect(nextSheet).toBeTruthy();
    expect(nextSheet.textContent).toContain(second.title);

    // Not at bottom yet: pull-up must be ignored so normal scrolling is unaffected
    Object.defineProperty(scrollBody, "scrollHeight", { configurable: true, value: 1400 });
    Object.defineProperty(scrollBody, "clientHeight", { configurable: true, value: 700 });
    Object.defineProperty(scrollBody, "scrollTop", { configurable: true, writable: true, value: 200 });

    act(() => {
      scrollBody.dispatchEvent(createTouchEvent("touchstart", 195, 560, scrollBody));
      scrollBody.dispatchEvent(createTouchEvent("touchmove", 195, 420, scrollBody));
      scrollBody.dispatchEvent(createTouchEvent("touchend", 195, 420, scrollBody));
    });
    expect(nextSheet.dataset.pullReady).toBe("false");
    expect(screen.getByRole("dialog", { name: first.title })).toBeTruthy();

    // Scroll to bottom and do a shallow pull (22px up -> 16px < flick/distance thresholds): tracks 1:1 then snaps back
    scrollBody.scrollTop = 700;
    act(() => {
      scrollBody.dispatchEvent(createTouchEvent("touchstart", 195, 560, scrollBody));
      scrollBody.dispatchEvent(createTouchEvent("touchmove", 195, 538, scrollBody));
    });
    expect(scrollBody.style.transform).toBe("translate3d(0, -16.0px, 0)");
    expect(nextSheet.style.visibility).toBe("visible");
    expect(nextSheet.style.transform).toBe("translate3d(0, 684.0px, 0)");
    expect(nextSheet.dataset.pullReady).toBe("false");
    act(() => {
      scrollBody.dispatchEvent(createTouchEvent("touchend", 195, 538, scrollBody));
    });
    expect(screen.getByRole("dialog", { name: first.title })).toBeTruthy();

    // Pull up past 16% threshold from bottom (140px up -> 134px >= 112px): next sheet rises 1:1 & seamlessly hands off to `second`
    act(() => {
      scrollBody.dispatchEvent(createTouchEvent("touchstart", 195, 560, scrollBody));
      scrollBody.dispatchEvent(createTouchEvent("touchmove", 195, 420, scrollBody));
    });
    expect(nextSheet.dataset.pullReady).toBe("true");
    expect(scrollBody.style.transform).toBe("translate3d(0, -134.0px, 0)");
    expect(nextSheet.style.transform).toBe("translate3d(0, 566.0px, 0)");
    act(() => {
      scrollBody.dispatchEvent(createTouchEvent("touchend", 195, 420, scrollBody));
    });

    const secondDialog = await screen.findByRole(
      "dialog",
      { name: second.title },
      { timeout: 2000 }
    );
    expect(secondDialog.querySelector('[data-pull-next-sheet="true"]')).toBeNull();
    const secondScroll = secondDialog.querySelector(".news-reader-scroll-body") as HTMLElement;
    const prevSheet = secondDialog.querySelector('[data-pull-prev-sheet="true"]') as HTMLElement;
    expect(prevSheet).toBeTruthy();
    expect(prevSheet.textContent).toContain(first.title);

    // Not at top: pull-down must be ignored so scrolling back up works normally
    Object.defineProperty(secondScroll, "scrollHeight", { configurable: true, value: 1400 });
    Object.defineProperty(secondScroll, "clientHeight", { configurable: true, value: 700 });
    Object.defineProperty(secondScroll, "scrollTop", { configurable: true, writable: true, value: 200 });
    act(() => {
      secondScroll.dispatchEvent(createTouchEvent("touchstart", 195, 220, secondScroll));
      secondScroll.dispatchEvent(createTouchEvent("touchmove", 195, 380, secondScroll));
      secondScroll.dispatchEvent(createTouchEvent("touchend", 195, 380, secondScroll));
    });
    expect(prevSheet.dataset.pullReady).toBe("false");
    expect(screen.getByRole("dialog", { name: second.title })).toBeTruthy();

    // At top (scrollTop = 0): pull down 140px tracks 1:1 and seamlessly returns to `first`
    secondScroll.scrollTop = 0;
    act(() => {
      secondScroll.dispatchEvent(createTouchEvent("touchstart", 195, 220, secondScroll));
      secondScroll.dispatchEvent(createTouchEvent("touchmove", 195, 360, secondScroll));
    });
    expect(prevSheet.dataset.pullReady).toBe("true");
    expect(secondScroll.style.transform).toBe("translate3d(0, 134.0px, 0)");
    expect(prevSheet.style.transform).toBe("translate3d(0, -566.0px, 0)");
    act(() => {
      secondScroll.dispatchEvent(createTouchEvent("touchend", 195, 360, secondScroll));
    });

    expect(
      await screen.findByRole("dialog", { name: first.title }, { timeout: 2000 })
    ).toBeTruthy();
  });

  it("renders pre-decoded covers without opacity-0 flash, includes covers in TikTok sheets, and auto-prefetches next page near the end", async () => {
    mockMobileViewport();

    const cachedCover = "https://cdn.example.com/cached-1.jpg";
    const nextCover = "https://cdn.example.com/next-2.jpg";
    markThumbLoaded(cachedCover);

    const items = [
      makeItem({ id: "page-1", title: "Bài Cache 1", thumbnailUrl: cachedCover }),
      makeItem({ id: "page-2", title: "Bài Cache 2", thumbnailUrl: nextCover }),
    ];
    const extraItem = makeItem({ id: "page-3", title: "Bài Trang Sau 3" });
    const counts = {
      total: 3, queued: 0, processing: 0, ready: 3, partial: 0, failed: 0,
      draft: 0, unread: 3, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 3, done: 0,
    };

    const fetchFeedSpy = vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [extraItem],
      counts,
      tags: [],
      duplicateTitles: {},
      hasMore: false,
      nextCursor: null,
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items,
              counts,
              tags: [],
              duplicateTitles: {},
              hasMore: true,
              nextCursor: "cursor-page-2",
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole("button", { name: items[0].title }));
    const dialog = screen.getByRole("dialog", { name: items[0].title });

    // Pre-decoded cover paints immediately with zero opacity-0 fade and eager high priority
    const activeCoverImg = dialog.querySelector(`img[src="${cachedCover}"]`) as HTMLImageElement;
    expect(activeCoverImg).toBeTruthy();
    expect(activeCoverImg.className).not.toContain("opacity-0");
    expect(activeCoverImg.getAttribute("loading")).toBe("eager");
    expect(activeCoverImg.getAttribute("referrerpolicy")).toBe("no-referrer");

    // Incoming TikTok next sheet includes the next article's cover so swap causes zero layout shift
    const nextSheet = dialog.querySelector('[data-pull-next-sheet="true"]') as HTMLElement;
    expect(nextSheet.querySelector(`img[src="${nextCover}"]`)).toBeTruthy();

    // Since item 0 of 2 is within the last 5 loaded items and hasMore=true, next page prefetches automatically
    await waitFor(() => {
      expect(fetchFeedSpy).toHaveBeenCalledWith(
        expect.objectContaining({ cursor: "cursor-page-2" })
      );
    });
  });
});
