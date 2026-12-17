// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { ToastProvider } from "@/components/ui/toast";
import { NewsBottomStatusDock } from "@/components/news/NewsBottomStatusDock";
import { NewsFeedClient } from "@/components/news/NewsFeedClient";
import { NewsReaderPanel } from "@/components/news/NewsReaderPanel";
import type { NewsItemDto } from "@/lib/news/schemas";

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

const SAMPLE_ITEM: NewsItemDto = {
  id: "news-mobile-1",
  slug: null,
  sourceUrl: "https://example.com/article",
  canonicalUrl: "https://example.com/article",
  domain: "example.com",
  platform: "article",
  origin: "share",
  sourceId: null,
  title: "Mobile Clean Reader Article",
  author: "Example",
  thumbnailUrl: null,
  tldr: "Tóm tắt ngắn gọn cho mobile.",
  takeaways: ["Ý chính 1"],
  tags: [],
  personalNote: null,
  ingestStatus: "ready",
  reviewStatus: "published",
  readState: "unread",
  isSaved: false,
  extractionMethod: "captions",
  extractionError: null,
  possibleDuplicateOfId: null,
  publishedAt: "2026-12-09T00:00:00.000Z",
  dismissedAt: null,
  archivedAt: null,
  compactSummary: null,
  createdAt: "2026-12-09T00:00:00.000Z",
  updatedAt: "2026-12-09T00:00:00.000Z",
};

describe("News mobile navigation and view-only reader cleanup", () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 844 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    cleanup();
  });

  it("renders icon+count bottom tab bar without text labels, center Thêm link CTA, and rightmost Chờ xử lý", () => {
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

    expect(buttons[0].textContent).toBe("11");
    expect(buttons[1].textContent).toBe("0");
    expect(buttons[2].textContent).toBe("");

    const activeBtn = buttons[3];
    expect(activeBtn.getAttribute("aria-current")).toBe("page");
    expect(activeBtn.textContent).toBe("2/5");

    const inboxBtn = buttons[4];
    expect(inboxBtn.getAttribute("aria-current")).toBeNull();
    expect(inboxBtn.textContent).toBe("6");

    fireEvent.click(inboxBtn);
    expect(onSelectView).toHaveBeenCalledWith("inbox");

    fireEvent.click(buttons[2]);
    expect(onOpenPaste).toHaveBeenCalledTimes(1);
  });

  it("replaces floating actions bubble with a clean header filter button and keeps bottom dock inside NewsFeedClient", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const { container } = render(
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

    // No floating bubble overlay on mobile news feed
    expect(container.querySelector("[data-floating-bubble]")).toBeNull();

    // Idle healthy worker button is hidden on mobile via lg:inline-flex
    const workerBtn = screen.getByRole("button", { name: "Worker OK" });
    expect(workerBtn.className).toContain("hidden");
    expect(workerBtn.className).toContain("lg:inline-flex");

    // Header filter button opens the filter sheet cleanly
    const filterBtn = screen.getByRole("button", { name: "Bộ lọc" });
    fireEvent.click(filterBtn);
    expect(await screen.findByRole("dialog", { name: "Bộ lọc tin" })).toBeTruthy();

    // Bottom status dock still navigates and opens Quick Paste
    const bottomDock = screen.getByRole("navigation", { name: "Trạng thái tin" });
    expect(within(bottomDock).getByRole("button", { name: "Chờ xử lý (6)" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(within(bottomDock).getByRole("button", { name: "Thêm link" }));
    expect(await screen.findByLabelText("Danh sách URL")).toBeTruthy();
  });

  it("opens the RSS sources sheet from a header button that only shows below lg", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ sources: [] }))));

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

    const sourcesBtn = screen.getByRole("button", { name: "Nguồn RSS & Cron" });
    expect(sourcesBtn.className).toContain("lg:hidden");
    fireEvent.click(sourcesBtn);
    expect(await screen.findByRole("dialog", { name: "Quản lý nguồn RSS & Cron" })).toBeTruthy();
  });

  it("hides empty note/tag forms on mobile NewsReaderPanel and renders existing note/tags read-only", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const emptyView = render(
      <NewsReaderPanel
        item={SAMPLE_ITEM}
        onToggleRead={vi.fn()}
        onToggleSave={vi.fn()}
        onDismiss={vi.fn()}
        onDelete={vi.fn()}
        onUpdateTags={vi.fn().mockResolvedValue(undefined)}
        onUpdateNote={vi.fn().mockResolvedValue(undefined)}
        onOpenExternal={vi.fn()}
      />
    );
    expect(screen.queryByText("Ghi chú cá nhân")).toBeNull();
    expect(screen.queryByPlaceholderText(/Thêm tag/i)).toBeNull();
    emptyView.unmount();

    render(
      <NewsReaderPanel
        item={{
          ...SAMPLE_ITEM,
          personalNote: "Ý hay để áp dụng cho CGent",
          tags: ["ai", "ux"],
        }}
        onToggleRead={vi.fn()}
        onToggleSave={vi.fn()}
        onDismiss={vi.fn()}
        onDelete={vi.fn()}
        onUpdateTags={vi.fn().mockResolvedValue(undefined)}
        onUpdateNote={vi.fn().mockResolvedValue(undefined)}
        onOpenExternal={vi.fn()}
      />
    );
    expect(screen.getByText("Ý hay để áp dụng cho CGent")).toBeTruthy();
    expect(screen.getByText("#ai")).toBeTruthy();
    expect(screen.getByText("#ux")).toBeTruthy();
    expect(screen.queryByPlaceholderText(/Thêm tag/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Xoá tag ai" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("hides topic strip, context strip, and card chevron on mobile, and shows floating Process tuần bubble on saved", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const inboxView = render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [SAMPLE_ITEM],
              counts: BASE_COUNTS,
              tags: [],
              duplicateTitles: {},
              hasMore: false,
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
            initialSources={[
              {
                id: "src-1",
                name: "Next.js Blog",
                feedUrl: "https://nextjs.org/feed.xml",
                domain: "nextjs.org",
                enabled: true,
                fetchIntervalDays: 1,
                fetchHour: 9,
                itemCount: 1,
                lastError: null,
                lastFetchedAt: null,
                defaultTopicSlug: "nextjs",
                createdAt: "2026-12-01T00:00:00.000Z",
                updatedAt: "2026-12-01T00:00:00.000Z",
              },
            ]}
            initialTopics={[{ slug: "nextjs", title: "Next.js" }]}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const quickStrip = screen.getByRole("group", { name: "Lọc nhanh theo Topic nguồn" });
    expect(quickStrip.className).toContain("hidden");
    expect(quickStrip.className).toContain("lg:flex");

    const markReadBtn = screen.getByRole("button", { name: "Đánh dấu đã đọc" });
    const unreadStrip = markReadBtn.closest("div.mx-auto");
    expect(unreadStrip?.className).toContain("hidden");
    expect(unreadStrip?.className).toContain("lg:flex");

    const card = inboxView.container.querySelector('[data-news-card-id="news-mobile-1"]');
    const chevron = card?.querySelector("svg.lucide-chevron-right");
    expect(chevron?.getAttribute("class")).toContain("hidden");
    expect(chevron?.getAttribute("class")).toContain("lg:block");
    expect(screen.queryByRole("button", { name: /^Process tuần \(/ })).toBeNull();
    inboxView.unmount();

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [{ ...SAMPLE_ITEM, isSaved: true }],
              counts: BASE_COUNTS,
              tags: [],
              duplicateTitles: {},
              hasMore: false,
            }}
            initialParams={{ view: "saved", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const fab = screen.getByRole("button", { name: "Process tuần (5 bài)" });
    const bubble = fab.closest("[data-floating-bubble]");
    expect(bubble).toBeTruthy();
    expect(bubble?.className).toContain("lg:hidden");
    fireEvent.click(fab);
    expect(await screen.findByRole("dialog", { name: "Process tuần" })).toBeTruthy();
  });
});
