// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { NewsItemDto, NewsSourceDto, NewsSourcePreviewDto } from "@/lib/news/schemas";
import { NEWS_CRON_SCHEDULE } from "@/lib/news/cron-schedule";
import { NEWS_BRAND_ICON_SRC } from "@/lib/pwa/brand-assets";
import * as newsService from "@/logic/news/newsService";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { ToastProvider } from "@/components/ui/toast";
import { NewsCard } from "@/components/news/NewsCard";
import { NewsFeedClient } from "@/components/news/NewsFeedClient";
import { NewsFeedHeader } from "@/components/news/NewsFeedHeader";
import { NewsReaderPanel } from "@/components/news/NewsReaderPanel";
import { QuickPasteDialog } from "@/components/news/QuickPasteDialog";
import { SourcesManagerSheet } from "@/components/news/SourcesManagerSheet";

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
    title: "Kiến trúc AI Agent đơn giản cho production",
    author: "Anthropic",
    thumbnailUrl: null,
    tldr: "Ưu tiên workflow đơn giản và structured JSON trước khi thêm agent phức tạp.",
    takeaways: ["Dùng schema rõ ràng.", "Chỉ leo thang chi phí khi cần."],
    tags: ["ai", "architecture"],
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

describe("news feed UI components", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders NewsCard Option 2 with status dot, crawl date (createdAt), colored status pills, hidden tags, and no quick actions", () => {
    const crawledJustNow = new Date(Date.now() - 2 * 60_000).toISOString();
    const item = makeItem({
      isSaved: true,
      tags: ["tip", "ai", "architecture"],
      publishedAt: "2025-01-10T08:00:00.000Z",
      createdAt: crawledJustNow,
    });
    const onSelect = vi.fn();

    render(<NewsCard item={item} onSelect={onSelect} />);

    expect(screen.getByText(item.title)).toBeTruthy();
    expect(screen.queryByText(item.tldr!)).toBeNull();
    expect(screen.getByText(/2 phút trước/)).toBeTruthy();
    expect(screen.queryByText(/10\/01\/2025/)).toBeNull();
    expect(screen.queryByText("Mẹo")).toBeNull();
    expect(screen.queryByText("Đã lưu")).toBeNull();
    expect(screen.getByLabelText("Đã lưu")).toBeTruthy();
    expect(screen.queryByLabelText("Chưa đọc")).toBeNull();
    expect(screen.queryByText("Mới")).toBeNull();
    expect(screen.queryByText("#ai")).toBeNull();
    expect(screen.queryByText("#architecture")).toBeNull();
    // The title button stretches over the whole row without establishing an :active containing block
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0].className.split(/\s+/)).toContain("static");
    expect(buttons[0].className.split(/\s+/)).not.toContain("relative");
    expect(buttons[0].className.split(/\s+/)).toContain("active:translate-none");
    expect(buttons[0].className.split(/\s+/)).not.toContain("active:translate-y-0");
    expect(buttons[0].className).toContain("after:inset-0");

    fireEvent.click(screen.getByRole("button", { name: item.title }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith(item);

    // Clicking non-title regions (metadata, status pill, or article surface) also activates the card once
    fireEvent.click(screen.getByText(/2 phút trước/));
    expect(onSelect).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByLabelText("Đã lưu"));
    expect(onSelect).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("article"));
    expect(onSelect).toHaveBeenCalledTimes(4);
  });

  it("toggles selection once when clicking anywhere on NewsCard in selectionMode without double-firing on checkbox", () => {
    const item = makeItem();
    const onSelect = vi.fn();
    const onToggleSelect = vi.fn();

    render(
      <NewsCard
        item={item}
        selectionMode
        isChecked={false}
        onToggleSelect={onToggleSelect}
        onSelect={onSelect}
      />
    );

    fireEvent.click(screen.getByText(new RegExp(item.domain)));
    expect(onToggleSelect).toHaveBeenCalledTimes(1);
    expect(onToggleSelect).toHaveBeenLastCalledWith(item.id);

    fireEvent.click(screen.getByRole("checkbox"));
    expect(onToggleSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("visually distinguishes unread inbox NewsCard rows from read rows without rendering Mới badge", () => {
    const unreadInboxItem = makeItem({ readState: "unread", isSaved: false });
    const unreadView = render(<NewsCard item={unreadInboxItem} onSelect={vi.fn()} />);

    expect(screen.queryByText("Mới")).toBeNull();
    const unreadArticle = unreadView.container.querySelector("article");
    expect(unreadArticle?.getAttribute("data-news-unread")).toBe("true");
    expect(unreadArticle?.className).toContain("border-[var(--status-target-border)]");
    unreadView.unmount();

    const readItem = makeItem({ readState: "read", isSaved: false });
    const { container } = render(<NewsCard item={readItem} onSelect={vi.fn()} />);

    expect(screen.queryByLabelText("Chưa đọc")).toBeNull();
    expect(screen.queryByText("Mới")).toBeNull();
    const readArticle = container.querySelector("article");
    expect(readArticle?.getAttribute("data-news-unread")).toBeNull();
    expect(readArticle?.className).toContain("bg-secondary/35");
    const titleSpan = container.querySelector("h2 button span");
    expect(titleSpan?.className).toContain("font-normal");
    expect(titleSpan?.className).toContain("text-muted-foreground");
  });

  it("shows icon-only status pills without error description text on failed and partial cards", () => {
    const failedItem = makeItem({
      title: "https://medium.com/@dev/postgres-indexing",
      ingestStatus: "failed",
      tldr: null,
      extractionError: "Trang yêu cầu đăng nhập",
    });

    render(<NewsCard item={failedItem} onSelect={vi.fn()} />);

    expect(screen.getByText("medium.com/@dev/postgres-indexing")).toBeTruthy();
    expect(screen.queryByText("Lỗi")).toBeNull();
    expect(screen.getByLabelText("Lỗi")).toBeTruthy();
    expect(screen.queryByText("Trang yêu cầu đăng nhập")).toBeNull();

    cleanup();

    const ffmpegPartial = makeItem({
      id: "partial-ffmpeg",
      ingestStatus: "partial",
      tldr: null,
      extractionError:
        "Transcript audio quá ngắn, chuyển sang đọc frame. | Vision: Command '['/usr/bin/ffmpeg']' timed out after 120 seconds",
    });
    render(<NewsCard item={ffmpegPartial} onSelect={vi.fn()} />);
    expect(screen.queryByText("Thiếu tóm tắt")).toBeNull();
    expect(screen.getByLabelText("Thiếu tóm tắt")).toBeTruthy();
    expect(screen.queryByText(/Hết thời gian trích xuất video/)).toBeNull();

    cleanup();

    const dismissedItem = makeItem({
      id: "dismissed-countdown",
      reviewStatus: "dismissed",
      isSaved: false,
      dismissedAt: new Date().toISOString(),
    });
    render(<NewsCard item={dismissedItem} onSelect={vi.fn()} />);
    expect(screen.getByLabelText("Đã bỏ qua")).toBeTruthy();
    expect(screen.getByText("14d")).toBeTruthy();
    expect(screen.queryByText(/Còn \d+d/)).toBeNull();

    cleanup();

    const photoUnsupported = makeItem({
      id: "failed-photo",
      ingestStatus: "failed",
      tldr: null,
      extractionError:
        "Metadata: ERROR: Unsupported URL: https://www.tiktok.com/@code4life.ai/photo/7711958820716563719",
    });
    render(<NewsCard item={photoUnsupported} onSelect={vi.fn()} />);
    expect(screen.getByLabelText("Lỗi")).toBeTruthy();
    expect(screen.queryByText(/Chưa hỗ trợ link ảnh TikTok/)).toBeNull();
  });

  function renderPanel(item: NewsItemDto, overrides: Partial<React.ComponentProps<typeof NewsReaderPanel>> = {}) {
    const props: React.ComponentProps<typeof NewsReaderPanel> = {
      item,
      onToggleRead: vi.fn(),
      onToggleSave: vi.fn(),
      onUnarchive: vi.fn(),
      onDismiss: vi.fn(),
      onDelete: vi.fn(),
      onUpdateTags: vi.fn(async () => {}),
      onOpenExternal: vi.fn(),
      ...overrides,
    };
    return { props, ...render(<NewsReaderPanel {...props} />) };
  }

  it("offers agent handoff and extraction for cron drafts without a server retry", () => {
    const errors = vi.spyOn(console, "error");
    try {
      renderPanel(makeItem({ origin: "cron", ingestStatus: "partial", extractionMethod: "metadata_only" }), { onRetry: vi.fn(), onLifecycleChange: vi.fn() });
      expect(screen.getByText("Chưa phân tích")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Chép lệnh Agent" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Chỉ trích xuất" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
      expect(errors.mock.calls.flat().join(" ")).not.toContain("same key");
    } finally {
      errors.mockRestore();
    }
  });

  it("offers the Agent command on shared items without the cron-only extract action", () => {
    renderPanel(makeItem({ origin: "share" }));
    expect(screen.getByRole("button", { name: "Chép lệnh Agent" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Chỉ trích xuất" })).toBeNull();
  });

  it("copies an Agent command that names the item and approves replacing its summary", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    try {
      renderPanel(makeItem({ id: "news-42", origin: "share" }));
      fireEvent.click(screen.getByRole("button", { name: "Chép lệnh Agent" }));
      expect(await screen.findByText(/Đã sao chép/)).toBeTruthy();
      const command = writeText.mock.calls[0][0];
      expect(command).toContain('["news-42"]');
      expect(command).toContain("replaceReady=true");
      expect(command).toContain("Giữ nguyên Lesson");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows a retry button only for failed or partial items with an extraction error", () => {
    const failed = makeItem({
      ingestStatus: "partial",
      tldr: null,
      extractionMethod: "metadata_only",
      extractionError: "Metadata: ERROR: Unsupported URL",
    });
    const onRetry = vi.fn();
    renderPanel(failed, { onRetry });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).toHaveBeenCalledWith(failed);

    cleanup();
    renderPanel(failed, { onRetry, isRetrying: true });
    const pending = screen.getByRole("button", { name: "Đang gửi lại" }) as HTMLButtonElement;
    expect(pending.disabled).toBe(true);

    cleanup();
    renderPanel(makeItem({ ingestStatus: "queued", extractionError: "Lỗi cũ" }), { onRetry });
    expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();

    cleanup();
    renderPanel(failed);
    expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
  });

  it("reingestNewsItem posts to the reingest route without forcing deep extraction", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ item: makeItem(), jobId: "job-2" }), { status: 202 })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const result = await newsService.reingestNewsItem("news 1", false);
      expect(result.jobId).toBe("job-2");
      expect(fetchMock).toHaveBeenCalledWith("/api/news/news%201/reingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceDeep: false }),
      });

      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "News item not found" }), { status: 404 })
      );
      await expect(newsService.reingestNewsItem("missing", false)).rejects.toThrow(
        "News item not found"
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders NewsReaderPanel details, thumbnail, 2-step delete, and tag editing without personal note", async () => {
    const item = makeItem({
      possibleDuplicateOfId: "news-0",
      personalNote: "Note cũ",
      thumbnailUrl: "https://i.ytimg.com/vi/abc/hqdefault.jpg",
      tags: ["tutorial", "ai", "architecture"],
    });
    const onUpdateTags = vi.fn(async () => {});
    const onDelete = vi.fn();

    renderPanel(item, {
      duplicateTitle: "Bài viết tương tự trước đó",
      onUpdateTags,
      onDelete,
    });

    expect(screen.getByText("Anthropic")).toBeTruthy();
    expect(screen.getByText("youtube.com")).toBeTruthy();
    expect(screen.queryByText("via Captions")).toBeNull();
    expect(screen.getByAltText(item.title)).toBeTruthy();
    expect(screen.getByText("Bài viết tương tự trước đó")).toBeTruthy();
    expect(screen.getByText("Dùng schema rõ ràng.")).toBeTruthy();
    expect(screen.queryByLabelText("Ghi chú cá nhân")).toBeNull();

    // Remove existing tag
    fireEvent.click(screen.getByRole("button", { name: "Xoá tag ai" }));
    expect(onUpdateTags).toHaveBeenCalledWith(item, ["tutorial", "architecture"]);

    // Add new tag
    const tagInput = screen.getByPlaceholderText("Thêm tag (vd: ai, nextjs)...");
    fireEvent.change(tagInput, { target: { value: "LLM" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm" }));
    await waitFor(() => {
      expect(onUpdateTags).toHaveBeenCalledWith(item, ["tutorial", "ai", "architecture", "llm"]);
    });

    // 2-step delete confirmation in bottom bar (Huỷ + Xác nhận xoá)
    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    expect(screen.queryByRole("button", { name: "Xác nhận xoá" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận xoá" }));
    expect(onDelete).toHaveBeenCalledWith(item);
  });

  it("renders 50/50 bottom bar without Đưa lại Chờ xử lý or Đưa vào Lesson, and supports Lưu from dismissed and Đưa lại Đã lưu from archived", () => {
    const inboxItem = makeItem();
    const { props: inboxProps } = renderPanel(inboxItem);
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    expect(inboxProps.onToggleSave).toHaveBeenCalledWith(inboxItem);
    expect(screen.queryByRole("button", { name: "Bỏ qua" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Đưa vào Lesson" })).toBeNull();
    cleanup();

    const savedItem = makeItem({ isSaved: true });
    const { props: savedProps } = renderPanel(savedItem);
    fireEvent.click(screen.getByRole("button", { name: "Đã lưu" }));
    expect(savedProps.onToggleSave).toHaveBeenCalledWith(savedItem);
    expect(screen.queryByRole("button", { name: "Bỏ qua" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Đưa lại Chờ xử lý" })).toBeNull();
    cleanup();

    const dismissedItem = makeItem({ reviewStatus: "dismissed" });
    const { props: dismissedProps } = renderPanel(dismissedItem);
    expect(screen.queryByRole("button", { name: "Bỏ qua" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Đưa lại Chờ xử lý" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    expect(dismissedProps.onToggleSave).toHaveBeenCalledWith(dismissedItem);
    cleanup();

    const archivedItem = makeItem({ isSaved: true, archivedAt: "2026-11-28T10:00:00.000Z", compactSummary: "Tóm tắt nén" });
    const { props: archivedProps } = renderPanel(archivedItem);
    expect(screen.getByText("Tóm tắt nén")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Đưa lại Đã lưu" }));
    expect(archivedProps.onUnarchive).toHaveBeenCalledWith(archivedItem);
  });

  it("auto-marks an item read after 3s even when polling re-renders it with new objects", () => {
    vi.useFakeTimers();
    try {
      const onToggleRead = vi.fn();
      const panelProps = (title: string): React.ComponentProps<typeof NewsReaderPanel> => ({
        item: makeItem({ title }),
        onToggleRead: (item: NewsItemDto, next: "read" | "unread") => onToggleRead(item, next),
        onToggleSave: vi.fn(),
        onDismiss: vi.fn(),
        onDelete: vi.fn(),
        onUpdateTags: vi.fn(async () => {}),
        onOpenExternal: vi.fn(),
      });

      const { rerender } = render(<NewsReaderPanel {...panelProps("Bản 1")} />);
      // A feed poll every 2s delivers a fresh item object and a fresh callback
      vi.advanceTimersByTime(2_000);
      rerender(<NewsReaderPanel {...panelProps("Bản 2")} />);
      vi.advanceTimersByTime(900);
      expect(onToggleRead).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);

      expect(onToggleRead).toHaveBeenCalledTimes(1);
      expect(onToggleRead).toHaveBeenCalledWith(
        expect.objectContaining({ id: "news-1", title: "Bản 2" }),
        "read"
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("saves items from the feed panel, moves on, and supports Tải thêm", async () => {
    const draft = makeItem({ id: "draft-1", title: "Bài RSS chờ duyệt", origin: "cron", reviewStatus: "draft" });
    const next = makeItem({ id: "news-2", title: "Bài kế tiếp" });
    const counts = {
      total: 3, queued: 0, processing: 0, ready: 3, partial: 0, failed: 0,
      draft: 1, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 3, done: 0,
    };
    // jsdom has no matchMedia; report a wide screen so list and reader render side by side
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const updateSpy = vi
      .spyOn(newsService, "updateNewsItem")
      .mockImplementation(async (id) => ({ item: id === draft.id ? draft : next }));
    const fetchSpy = vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [draft, next], counts, tags: [], duplicateTitles: {}, hasMore: true,
    });

    render(
      <NuqsTestingAdapter>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [draft, next], counts, tags: [], duplicateTitles: {}, hasMore: true }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    expect(screen.getByRole("heading", { level: 1, name: "Bài RSS chờ duyệt" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("draft-1", { isSaved: true });
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Bài kế tiếp" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("news-2", { isSaved: true });
    });

    fireEvent.click(screen.getByRole("button", { name: "Tải thêm" }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(expect.objectContaining({ limit: 120 }));
    });
  });

  it("keeps the new tab's list when a slow refresh of the old tab resolves later", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const pending = makeItem({ id: "pending-1", title: "Bài chờ xử lý" });
    const saved = makeItem({ id: "saved-1", title: "Bài đã lưu", isSaved: true });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 1, done: 0,
    };
    const feedOf = (items: NewsItemDto[], nextCounts = counts) => ({
      items,
      counts: nextCounts,
      tags: [],
      duplicateTitles: {},
      hasMore: false,
    });

    let resolveSlowInbox: (value: ReturnType<typeof feedOf>) => void = () => {};
    vi.spyOn(newsService, "updateNewsItem").mockResolvedValue({ item: pending });
    vi.spyOn(newsService, "fetchNewsFeed").mockImplementation((params) =>
      params?.view === "saved"
        ? Promise.resolve(feedOf([saved], { ...counts, saved: 1, inbox: 0, done: 1 }))
        : new Promise((resolve) => {
            resolveSlowInbox = resolve;
          })
    );

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient initialData={feedOf([pending])} initialParams={{ view: "inbox", sort: "latest" }} />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    // Saving an item starts a refresh of the inbox that is still in flight...
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(newsService.fetchNewsFeed).toHaveBeenCalledTimes(1));
    // ...when the Owner switches to the saved tab
    fireEvent.click(screen.getByRole("button", { name: /^Đã lưu\s*1$/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Bài đã lưu" })).toBeTruthy();

    resolveSlowInbox(feedOf([pending]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByRole("heading", { level: 1, name: "Bài đã lưu" })).toBeTruthy();
    expect(screen.queryByText("Bài chờ xử lý")).toBeNull();
    // The stale inbox response was dropped, so the saved tab never had to be fetched again
    const savedFetches = vi
      .mocked(newsService.fetchNewsFeed)
      .mock.calls.filter(([params]) => params?.view === "saved");
    expect(savedFetches).toHaveLength(1);
  });

  it("shows error banner without skeleton when switching tabs fails", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const pending = makeItem({ id: "pending-1", title: "Bài chờ xử lý" });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 1, savedArchived: 0, dismissed: 0, queue: 0, inbox: 1, done: 1,
    };
    vi.spyOn(newsService, "fetchNewsFeed").mockRejectedValue(new Error("Mạng gián đoạn"));

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [pending], counts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole("button", { name: /^Đã lưu\s*1$/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Mạng gián đoạn")).toBeTruthy();
    expect(screen.queryByLabelText("Đang tải bài")).toBeNull();
  });

  it("submits pasted URLs in QuickPasteDialog and closes modal on success", async () => {
    const queuedItem = makeItem({ id: "news-new", domain: "github.com" });
    const ingestSpy = vi
      .spyOn(newsService, "ingestNewsUrl")
      .mockResolvedValue({ status: "queued", item: queuedItem, jobId: "job-1" });
    const onIngested = vi.fn();
    const onClose = vi.fn();

    render(
      <QuickPasteDialog open={true} onClose={onClose} onIngested={onIngested} />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("roadmap-theme");
    expect(screen.queryByText("Phân tích sâu")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();

    const textarea = screen.getByLabelText("Danh sách URL");
    fireEvent.change(textarea, {
      target: { value: "https://github.com/vercel/next.js\nhttps://github.com/vercel/next.js" },
    });
    expect(screen.getByText("1 link")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Đưa vào hàng đợi" }));

    await waitFor(() => {
      expect(ingestSpy).toHaveBeenCalledWith({
        url: "https://github.com/vercel/next.js",
        origin: "manual",
      });
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(onIngested).toHaveBeenCalledTimes(1);
  });

  it("keeps QuickPasteDialog open and shows error when ingest fails", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockRejectedValue(
      new Error("Domain chưa nằm trong whitelist")
    );
    const onIngested = vi.fn();
    const onClose = vi.fn();

    render(
      <QuickPasteDialog open={true} onClose={onClose} onIngested={onIngested} />
    );

    fireEvent.change(screen.getByLabelText("Danh sách URL"), {
      target: { value: "https://example.com/post" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Đưa vào hàng đợi" }));

    expect(await screen.findByText("Domain chưa nằm trong whitelist")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(onIngested).not.toHaveBeenCalled();
  });

  it("renders SourcesManagerSheet, creates a source, and triggers manual cron sync", async () => {
    const sampleSource = {
      id: "src-1",
      name: "Vercel Blog",
      feedUrl: "https://vercel.com/atom",
      domain: "vercel.com",
      enabled: true,
      fetchIntervalDays: 1,
      fetchHour: 11,
      itemCount: 0,
      lastFetchedAt: null,
      lastError: null,
      createdAt: "2026-11-22T07:00:00.000Z",
      updatedAt: "2026-11-22T07:00:00.000Z",
    };

    const previewSpy = vi.spyOn(newsService, "previewNewsSource").mockResolvedValue(
      makePreview({
        resolvedFeedUrl: "https://vercel.com/atom",
        siteHost: "vercel.com",
        feedTitle: "Vercel Blog",
      })
    );
    const createSpy = vi
      .spyOn(newsService, "createNewsSource")
      .mockResolvedValue({ source: sampleSource });
    vi.spyOn(newsService, "fetchNewsSources").mockResolvedValue({
      sources: [sampleSource],
    });
    const syncSpy = vi.spyOn(newsService, "triggerNewsCronSync").mockResolvedValue({
      sourcesProcessed: 1,
      totalQueued: 2,
      totalDuplicates: 0,
      results: [
        {
          sourceId: "src-1",
          sourceName: "Vercel Blog",
          queued: 2,
          duplicates: 0,
          skippedErrors: 1,
          error: null,
        },
      ],
    });
    const onChanged = vi.fn();

    render(
      <SourcesManagerSheet
        open={true}
        initialSources={[]}
        onClose={vi.fn()}
        onChanged={onChanged}
      />
    );

    // Only the page link is required; an empty name, the feed URL and domain come from feed detection
    expect((screen.getByLabelText("Tên nguồn (tuỳ chọn)") as HTMLInputElement).value).toBe("");
    expect(screen.queryByLabelText("Tags mặc định (phân tách dấu phẩy)")).toBeNull();
    fireEvent.change(screen.getByLabelText("Link trang hoặc feed"), {
      target: { value: "https://vercel.com/blog" },
    });
    // Automatic scans use the per-source Vietnam hour.
    const intervalGroup = screen.getByRole("radiogroup", { name: "Tần suất quét tự động" });
    expect(
      within(intervalGroup)
        .getByRole("radio", { name: "Mỗi ngày" })
        .getAttribute("aria-checked")
    ).toBe("true");
    fireEvent.change(screen.getByLabelText("Giờ quét (Việt Nam)"), { target: { value: "13" } });
    fireEvent.click(within(intervalGroup).getByRole("radio", { name: "Mỗi 3 ngày" }));
    fireEvent.click(screen.getByRole("button", { name: "Thêm nguồn" }));

    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith("https://vercel.com/blog");
      expect(createSpy).toHaveBeenCalledWith({
        name: "Vercel Blog",
        feedUrl: "https://vercel.com/atom",
        domain: "vercel.com",
        enabled: true,
        fetchIntervalDays: 3,
        fetchHour: 13,
        lazySummarize: true,
      });
    });

    // The list renders only after reloadSources() resolves, which is after createNewsSource()
    expect(await screen.findByText("Vercel Blog")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Quét tất cả ngay" }));
    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledWith({});
      expect(onChanged).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText(/1 link bị bỏ qua/)).toBeTruthy();
  });

  it("detects the feed on paste, shows it for manual checking, and adds it without detecting again", async () => {
    const discoveredSource = {
      id: "src-sub",
      name: "Goon",
      feedUrl: "https://goonnguyen.substack.com/feed",
      domain: "goonnguyen.substack.com",
      enabled: true,
      fetchIntervalDays: 1,
      fetchHour: 11,
      itemCount: 0,
      lastFetchedAt: null,
      lastError: null,
      createdAt: "2026-11-23T07:00:00.000Z",
      updatedAt: "2026-11-23T07:00:00.000Z",
    };

    const previewSpy = vi.spyOn(newsService, "previewNewsSource").mockResolvedValue(
      makePreview({
        resolvedFeedUrl: "https://goonnguyen.substack.com/feed",
        siteHost: "goonnguyen.substack.com",
        feedTitle: "Goon",
      })
    );
    const createSpy = vi
      .spyOn(newsService, "createNewsSource")
      .mockResolvedValue({ source: discoveredSource });
    vi.spyOn(newsService, "fetchNewsSources").mockResolvedValue({
      sources: [discoveredSource],
    });

    render(
      <ToastProvider>
        <SourcesManagerSheet
          open={true}
          initialSources={[]}
          onClose={vi.fn()}
          onChanged={vi.fn()}
        />
      </ToastProvider>
    );

    const urlField = screen.getByLabelText("Link trang hoặc feed") as HTMLInputElement;
    fireEvent.paste(urlField, {
      clipboardData: { getData: () => "https://goonnguyen.substack.com/" },
    });

    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith("https://goonnguyen.substack.com/");
      expect(urlField.value).toBe("https://goonnguyen.substack.com/feed");
    });
    expect(screen.getByRole("button", { name: "Kiểm tra feed" })).toBeTruthy();

    // Detection fills the empty name; the Owner can still rename before adding
    const nameField = screen.getByLabelText("Tên nguồn (tuỳ chọn)") as HTMLInputElement;
    expect(nameField.value).toBe("Goon");
    fireEvent.change(nameField, { target: { value: "Goon Weekly" } });

    fireEvent.click(screen.getByRole("button", { name: "Thêm nguồn" }));
    expect(
      await screen.findByText('Đã thêm nguồn "Goon" (goonnguyen.substack.com/feed)')
    ).toBeTruthy();
    expect(previewSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).toHaveBeenCalledWith({
      name: "Goon Weekly",
      feedUrl: "https://goonnguyen.substack.com/feed",
      domain: "goonnguyen.substack.com",
      enabled: true,
      fetchIntervalDays: 1,
      lazySummarize: true,
    });
  });

  it("auto-selects recommendedTopicSlug on paste when high confidence and respects Owner switching back to free", async () => {
    const sampleTopics = [
      { slug: "nextjs", title: "Next.js" },
      { slug: "ai-agent", title: "Ai Agent" },
    ];
    const createdSource = {
      id: "src-next",
      name: "Next.js Blog",
      feedUrl: "https://nextjs.org/feed.xml",
      domain: "nextjs.org",
      defaultTopicSlug: "nextjs",
      enabled: true,
      fetchIntervalDays: 1,
      fetchHour: 7,
      itemCount: 0,
      lastFetchedAt: null,
      lastError: null,
      createdAt: "2026-12-07T07:00:00.000Z",
      updatedAt: "2026-12-07T07:00:00.000Z",
    };

    vi.spyOn(newsService, "previewNewsSource").mockResolvedValue(
      makePreview({
        resolvedFeedUrl: "https://nextjs.org/feed.xml",
        siteHost: "nextjs.org",
        feedTitle: "Next.js Blog",
        recommendedTopicSlug: "nextjs",
        suggestedTopics: [
          {
            slug: "nextjs",
            title: "Next.js",
            confidence: "high",
            reason: "Khớp trực tiếp tên feed / URL với Topic Next.js",
          },
        ],
      })
    );
    const createSpy = vi
      .spyOn(newsService, "createNewsSource")
      .mockResolvedValue({ source: createdSource });
    vi.spyOn(newsService, "fetchNewsSources").mockResolvedValue({
      sources: [createdSource],
    });

    render(
      <ToastProvider>
        <SourcesManagerSheet
          open={true}
          initialSources={[]}
          topics={sampleTopics}
          onClose={vi.fn()}
          onChanged={vi.fn()}
        />
      </ToastProvider>
    );

    const urlField = screen.getByLabelText("Link trang hoặc feed") as HTMLInputElement;
    fireEvent.paste(urlField, {
      clipboardData: { getData: () => "https://nextjs.org/blog" },
    });

    const topicSelect = (await screen.findByLabelText(
      "Topic mặc định khi Process (tuỳ chọn)"
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(topicSelect.value).toBe("nextjs");
    });

    // Owner can clear back to Free in 1 click ("Để tự do") or re-pick via suggestion pill
    fireEvent.click(screen.getByRole("button", { name: "Để tự do" }));
    expect(topicSelect.value).toBe("");

    const suggestionGroup = screen.getByRole("group", { name: "Gợi ý Topic phù hợp" });
    fireEvent.click(within(suggestionGroup).getByRole("button", { name: "Next.js" }));
    expect(topicSelect.value).toBe("nextjs");

    fireEvent.click(screen.getByRole("button", { name: "Thêm nguồn" }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          feedUrl: "https://nextjs.org/feed.xml",
          defaultTopicSlug: "nextjs",
        })
      );
    });
  });

  it("renders quick Topic filter strip on /news when sources have defaultTopicSlug and filters feed in 1 tap", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const nextItem = makeItem({ id: "n-next", title: "Next.js 16.5 Release", sourceId: "src-next" });
    const aiItem = makeItem({ id: "n-ai", title: "OpenAI Agent SDK", sourceId: "src-ai" });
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
    const sourcesWithTopics: NewsSourceDto[] = [
      {
        id: "src-next",
        name: "Release notes from next.js",
        feedUrl: "https://github.com/vercel/next.js/releases.atom",
        domain: "github.com",
        defaultTopicSlug: "nextjs",
        enabled: true,
        fetchIntervalDays: 1,
        fetchHour: 7,
        itemCount: 1,
        lastFetchedAt: null,
        lastError: null,
        createdAt: "2026-12-07T00:00:00.000Z",
        updatedAt: "2026-12-07T00:00:00.000Z",
      },
      {
        id: "src-ai",
        name: "OpenAI News",
        feedUrl: "https://openai.com/news/rss.xml",
        domain: "openai.com",
        defaultTopicSlug: "ai-agent",
        enabled: true,
        fetchIntervalDays: 1,
        fetchHour: 7,
        itemCount: 1,
        lastFetchedAt: null,
        lastError: null,
        createdAt: "2026-12-07T00:00:00.000Z",
        updatedAt: "2026-12-07T00:00:00.000Z",
      },
    ];

    const fetchSpy = vi
      .spyOn(newsService, "fetchNewsFeed")
      .mockImplementation(async (params) => ({
        items: params?.topicSlug === "nextjs" ? [nextItem] : [nextItem, aiItem],
        counts,
        tags: [],
        duplicateTitles: {},
        hasMore: false,
      }));

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [nextItem, aiItem],
              counts,
              tags: [],
              duplicateTitles: {},
              hasMore: false,
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
            initialSources={sourcesWithTopics}
            initialTopics={[
              { slug: "nextjs", title: "Next.js" },
              { slug: "ai-agent", title: "Ai Agent" },
            ]}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const quickStrip = screen.getByRole("group", { name: "Lọc nhanh theo Topic nguồn" });
    fireEvent.click(within(quickStrip).getByRole("button", { name: "Next.js" }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ topicSlug: "nextjs", view: "inbox" })
      );
    });
    expect(await screen.findByRole("button", { name: "Bỏ lọc Topic: Next.js" })).toBeTruthy();

    fireEvent.click(within(quickStrip).getByRole("button", { name: "Tất cả" }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ topicSlug: undefined, view: "inbox" })
      );
    });
  });

  it("lists feeds suggested from related pages when the pasted page has none, and checks one on click", async () => {
    const previewSpy = vi
      .spyOn(newsService, "previewNewsSource")
      .mockRejectedValueOnce(
        new newsService.NewsSourcePreviewError(
          "Trang này không có RSS/Atom/JSON feed, nhưng tìm thấy 1 feed liên quan. Chọn một feed bên dưới để kiểm tra.",
          "FEED_NOT_FOUND",
          [{ url: "https://openai.com/news/rss.xml", title: "OpenAI News", format: "rss" }]
        )
      )
      .mockResolvedValueOnce(
        makePreview({
          resolvedFeedUrl: "https://openai.com/news/rss.xml",
          siteHost: "openai.com",
          feedTitle: "OpenAI News",
        })
      );

    render(
      <SourcesManagerSheet open={true} initialSources={[]} onClose={vi.fn()} onChanged={vi.fn()} />
    );

    const urlField = screen.getByLabelText("Link trang hoặc feed") as HTMLInputElement;
    fireEvent.paste(urlField, { clipboardData: { getData: () => "https://openai.com/" } });

    const group = await screen.findByRole("group", { name: "Feed gợi ý" });
    expect(screen.getByRole("alert").textContent).toContain("tìm thấy 1 feed liên quan");
    fireEvent.click(within(group).getByRole("button", { name: /OpenAI News/ }));

    await waitFor(() => {
      expect(previewSpy).toHaveBeenLastCalledWith("https://openai.com/news/rss.xml");
      expect(urlField.value).toBe("https://openai.com/news/rss.xml");
    });
    expect(screen.queryByRole("group", { name: "Feed gợi ý" })).toBeNull();
    expect((screen.getByLabelText("Tên nguồn (tuỳ chọn)") as HTMLInputElement).value).toBe(
      "OpenAI News"
    );
  });

  it("shows RSS & Cron and Worker actions directly in the left sidebar and updates worker status on click", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const emptyCounts = {
      total: 0, queued: 0, processing: 0, ready: 0, partial: 0, failed: 0,
      draft: 0, unread: 0, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 0, done: 0,
    };
    const healthSpy = vi
      .spyOn(newsService, "fetchNewsWorkerHealth")
      .mockResolvedValue({ configured: true, status: "ok" });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [], counts: emptyCounts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
            initialWorkerHealth={{ configured: false, status: "unconfigured" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    expect(screen.queryByRole("button", { name: "Làm mới" })).toBeNull();
    expect(screen.getByRole("button", { name: "RSS & Cron (0)" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Worker Chưa gắn" }));

    await waitFor(() => {
      expect(healthSpy).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByRole("button", { name: "Worker OK" })).toBeTruthy();
  });

  function makeSource(overrides: Partial<NewsSourceDto> = {}): NewsSourceDto {
    return {
      id: "src-1",
      name: "Vercel Blog",
      feedUrl: "https://vercel.com/atom",
      domain: "vercel.com",
      enabled: true,
      fetchIntervalDays: 1,
      fetchHour: 11,
      itemCount: 0,
      lastFetchedAt: null,
      lastError: null,
      createdAt: "2026-11-22T07:00:00.000Z",
      updatedAt: "2026-11-22T07:00:00.000Z",
      ...overrides,
    };
  }

  function makePreview(overrides: Partial<NewsSourcePreviewDto> = {}): NewsSourcePreviewDto {
    return {
      resolvedFeedUrl: "https://example.com/feed.xml",
      siteHost: "example.com",
      feedTitle: "Example",
      format: "rss",
      candidates: [],
      itemCount: 3,
      sampleItems: [],
      warnings: [],
      ...overrides,
    };
  }

  it("applies roadmap-theme on SourcesManagerSheet, shows cron schedule, and renders empty state", () => {
    render(
      <SourcesManagerSheet
        open={true}
        initialSources={[]}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("roadmap-theme");
    expect(dialog.className).toContain("inset-y-0");
    expect(dialog.className).toContain("right-0");
    expect(dialog.querySelector("[data-sheet-handle]")).toBeNull();
    expect(screen.getByText(`Tự động: ${NEWS_CRON_SCHEDULE.label}`)).toBeTruthy();
    expect(screen.getByText(/Chưa có nguồn RSS nào/)).toBeTruthy();
  });

  it("shows alert error and preserves create form values when createNewsSource fails", async () => {
    vi.spyOn(newsService, "previewNewsSource").mockResolvedValue(
      makePreview({ resolvedFeedUrl: "https://broken.example.com/feed" })
    );
    vi.spyOn(newsService, "createNewsSource").mockRejectedValue(
      new Error("Không tìm thấy RSS/Atom hợp lệ")
    );
    const onChanged = vi.fn();

    render(
      <SourcesManagerSheet
        open={true}
        initialSources={[]}
        onClose={vi.fn()}
        onChanged={onChanged}
      />
    );

    const feedField = screen.getByLabelText("Link trang hoặc feed") as HTMLInputElement;

    fireEvent.change(feedField, { target: { value: "https://broken.example.com/feed" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm nguồn" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Không tìm thấy RSS/Atom hợp lệ");
    expect(feedField.value).toBe("https://broken.example.com/feed");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("supports lastError display, per-source sync, toggle enabled, inline edit diff, and 2-step delete", async () => {
    const initialSource = makeSource({
      id: "src-edit",
      name: "Anthropic News",
      feedUrl: "https://anthropic.com/feed.xml",
      itemCount: 12,
      domain: "anthropic.com",
      enabled: true,
      fetchIntervalDays: 1,
      fetchHour: 11,
      lastError: "HTTP 500 timeout khi tải feed",
    });

    const syncSpy = vi.spyOn(newsService, "triggerNewsCronSync").mockResolvedValue({
      sourcesProcessed: 1,
      totalQueued: 1,
      totalDuplicates: 0,
      results: [
        {
          sourceId: initialSource.id,
          sourceName: initialSource.name,
          queued: 1,
          duplicates: 0,
          skippedErrors: 0,
          error: null,
        },
      ],
    });
    const updateSpy = vi
      .spyOn(newsService, "updateNewsSource")
      .mockResolvedValue({ source: initialSource });
    const deleteSpy = vi
      .spyOn(newsService, "deleteNewsSource")
      .mockResolvedValue({ deleted: true });
    vi.spyOn(newsService, "fetchNewsSources").mockResolvedValue({
      sources: [initialSource],
    });
    const onChanged = vi.fn();

    render(
      <ToastProvider>
        <SourcesManagerSheet
          open={true}
          initialSources={[initialSource]}
          onClose={vi.fn()}
          onChanged={onChanged}
        />
      </ToastProvider>
    );

    // lastError banner
    expect(screen.getByText("HTTP 500 timeout khi tải feed")).toBeTruthy();
    // Count badge of items collected from the source
    expect(screen.getByLabelText("12 bài").textContent).toBe("12");

    // Menu order: edit, scan, history, then disable and delete
    fireEvent.click(screen.getByRole("button", { name: "Tuỳ chọn nguồn Anthropic News" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Chỉnh sửa",
      "Quét ngay",
      "Lịch sử quét",
      "Tắt nguồn",
      "Xoá nguồn",
    ]);

    // Scan history opens under the card from the menu
    const scansSpy = vi.spyOn(newsService, "fetchNewsSourceScans").mockResolvedValue({
      scans: [
        {
          id: "scan-2",
          trigger: "manual",
          queued: 0,
          duplicates: 0,
          skippedErrors: 0,
          notModified: false,
          error: "HTTP 500 timeout khi tải feed",
          items: [],
          createdAt: "2026-11-25T04:05:00.000Z",
        },
        {
          id: "scan-1",
          trigger: "cron",
          queued: 2,
          duplicates: 1,
          skippedErrors: 1,
          notModified: false,
          error: null,
          items: [
            { id: "item-1", title: "v16.4.6", url: "https://github.com/vercel/next.js/releases/tag/v16.4.6" },
            { id: "item-2", title: "v16.4.5", url: "https://github.com/vercel/next.js/releases/tag/v16.4.5" },
          ],
          createdAt: "2026-11-24T04:00:00.000Z",
        },
      ],
    });
    fireEvent.click(screen.getByRole("menuitem", { name: "Lịch sử quét" }));
    const history = await screen.findByRole("region", { name: "Lịch sử quét" });
    expect(scansSpy).toHaveBeenCalledWith("src-edit");
    expect(await within(history).findByText("+2 mới · 1 trùng · 1 bỏ qua")).toBeTruthy();
    expect(within(history).getByText("Tự động")).toBeTruthy();
    expect(within(history).getByText("HTTP 500 timeout khi tải feed")).toBeTruthy();

    // Scan items with newly queued articles are collapsed by default and expand to show #1, #2 titles
    expect(within(history).queryByText("v16.4.6")).toBeNull();
    const scanToggle = within(history)
      .getByText("+2 mới · 1 trùng · 1 bỏ qua")
      .closest("button") as HTMLButtonElement;
    expect(scanToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(scanToggle);
    expect(scanToggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(history).getByText("#1")).toBeTruthy();
    expect(within(history).getByRole("link", { name: "v16.4.6" })).toBeTruthy();
    expect(within(history).getByText("#2")).toBeTruthy();
    expect(within(history).getByRole("link", { name: "v16.4.5" })).toBeTruthy();
    // Error / 0-item scan rows remain non-collapsible
    expect(within(history).getByText("HTTP 500 timeout khi tải feed").closest("button")).toBeNull();

    // Per-source sync via ActionMenu refreshes the open history
    fireEvent.click(screen.getByRole("button", { name: "Tuỳ chọn nguồn Anthropic News" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Quét ngay" }));
    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledWith({ sourceId: "src-edit" });
      expect(scansSpy).toHaveBeenCalledTimes(2);
    });
    fireEvent.click(screen.getByRole("button", { name: "Đóng lịch sử quét" }));
    expect(screen.queryByRole("region", { name: "Lịch sử quét" })).toBeNull();

    // Collapsible History button directly on the card opens and collapses scan history in 1 click
    fireEvent.click(screen.getByRole("button", { name: "History Anthropic News" }));
    expect(await screen.findByRole("region", { name: "Lịch sử quét" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ẩn History Anthropic News" }));
    expect(screen.queryByRole("region", { name: "Lịch sử quét" })).toBeNull();

    // Toggle enabled via ActionMenu
    fireEvent.click(await screen.findByRole("button", { name: "Tuỳ chọn nguồn Anthropic News" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Tắt nguồn" }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("src-edit", { enabled: false });
    });

    // Inline edit: Huỷ closes without API call; Lưu sends minimal diff
    fireEvent.click(screen.getByRole("button", { name: "Tuỳ chọn nguồn Anthropic News" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Chỉnh sửa" }));

    const editForm = screen.getByRole("form", { name: "Chỉnh sửa nguồn Anthropic News" });
    fireEvent.click(within(editForm).getByRole("button", { name: "Huỷ" }));
    expect(screen.queryByRole("form", { name: "Chỉnh sửa nguồn Anthropic News" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Tuỳ chọn nguồn Anthropic News" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Chỉnh sửa" }));

    const reopenedEditForm = screen.getByRole("form", {
      name: "Chỉnh sửa nguồn Anthropic News",
    });
    // Edit form shares the add form's fields, plus the name
    expect(within(reopenedEditForm).getByLabelText("Link trang hoặc feed")).toBeTruthy();
    expect(within(reopenedEditForm).queryByLabelText("Domain bài viết (tuỳ chọn)")).toBeNull();
    fireEvent.change(within(reopenedEditForm).getByLabelText("Tên nguồn"), {
      target: { value: "Anthropic Engineering" },
    });
    fireEvent.click(within(reopenedEditForm).getByRole("button", { name: "Lưu" }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("src-edit", {
        name: "Anthropic Engineering",
      });
    });

    // 2-step delete: first click asks for confirmation, second click deletes
    fireEvent.click(screen.getByRole("button", { name: "Tuỳ chọn nguồn Anthropic News" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Xoá nguồn" }));
    expect(deleteSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith("src-edit");
    });
  });

  it("validates whitespace-only create inputs and renders destructive sync summary when all sources fail", async () => {
    const createSpy = vi.spyOn(newsService, "createNewsSource");
    const customDomain = `${"sub.".repeat(20)}example.com`;
    const failingSource = makeSource({
      id: "src-fail",
      name: "Slow Feed",
      feedUrl: "https://feed.example.com/rss.xml",
      domain: customDomain,
    });

    let resolveSync: (value: Awaited<ReturnType<typeof newsService.triggerNewsCronSync>>) => void = () => {};
    vi.spyOn(newsService, "triggerNewsCronSync").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSync = resolve;
        })
    );
    vi.spyOn(newsService, "fetchNewsSources").mockResolvedValue({
      sources: [failingSource],
    });

    render(
      <ToastProvider>
        <SourcesManagerSheet
          open={true}
          initialSources={[failingSource]}
          onClose={vi.fn()}
          onChanged={vi.fn()}
        />
      </ToastProvider>
    );

    // Custom domain badge truncates with full title on the default Danh sách tab
    const domainBadge = screen.getByTitle(customDomain);
    expect(domainBadge.className).toContain("max-w-[12rem]");
    expect(domainBadge.className).toContain("truncate");

    // While syncing all sources, the per-source menu (holding "Quét ngay") is hidden to avoid concurrent sync collisions
    fireEvent.click(screen.getByRole("button", { name: "Quét tất cả ngay" }));
    expect(screen.queryByRole("button", { name: "Tuỳ chọn nguồn Slow Feed" })).toBeNull();

    // Switching to "Thêm mới" tab validates whitespace-only link keeps "Thêm nguồn" disabled
    fireEvent.click(screen.getByRole("tab", { name: /Thêm mới/ }));
    const feedField = screen.getByLabelText("Link trang hoặc feed");
    fireEvent.change(feedField, { target: { value: "   " } });
    const addBtn = screen.getByRole("button", { name: "Thêm nguồn" }) as HTMLButtonElement;
    expect(addBtn.disabled).toBe(true);
    fireEvent.click(addBtn);
    expect(createSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("tab", { name: /Danh sách/ }));

    resolveSync({
      sourcesProcessed: 1,
      totalQueued: 0,
      totalDuplicates: 0,
      results: [
        {
          sourceId: "src-fail",
          sourceName: "Slow Feed",
          queued: 0,
          duplicates: 0,
          skippedErrors: 0,
          error: "HTTP 403 bị chặn bot",
        },
      ],
    });

    const statusBanner = await screen.findByRole("status");
    expect(statusBanner.className).toContain("border-destructive/30");
    expect(statusBanner.className).toContain("text-destructive");
    expect(statusBanner.className).not.toContain("text-[var(--status-known)]");
    expect(statusBanner.textContent).toContain("Đã quét 1 nguồn: +0 bài mới vào Chờ xử lý");
    expect(statusBanner.textContent).toContain("Slow Feed: HTTP 403 bị chặn bot");
  });

  it("opens NewsFilterBottomSheet with 6 -> +5 progressive tag disclosure from Header E filter button", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const manyTags = Array.from({ length: 8 }, (_, idx) => ({
      tag: `tag-${idx + 1}`,
      count: 8 - idx,
    }));
    const emptyCounts = {
      total: 0, queued: 0, processing: 0, ready: 0, partial: 0, failed: 0,
      draft: 0, unread: 0, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 0, done: 0,
    };

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [], counts: emptyCounts, tags: manyTags, duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Lọc" }));
    const sheetDialog = await screen.findByRole("dialog", { name: "Bộ lọc tin" });
    expect(within(sheetDialog).getByText("#tag-1")).toBeTruthy();
    expect(within(sheetDialog).getByText("#tag-6")).toBeTruthy();
    expect(within(sheetDialog).queryByText("#tag-7")).toBeNull();

    fireEvent.click(within(sheetDialog).getByRole("button", { name: "Xem thêm (2)" }));
    expect(within(sheetDialog).getByText("#tag-7")).toBeTruthy();
    expect(within(sheetDialog).getByText("#tag-8")).toBeTruthy();

    fireEvent.click(within(sheetDialog).getByRole("button", { name: "Thu gọn" }));
    expect(within(sheetDialog).queryByText("#tag-7")).toBeNull();
  });

  it("renders clean channel/author/domain/date-time header and 1/total counter without arrows or close button", () => {
    renderPanel(
      makeItem({ author: "Lee Robinson", domain: "vercel.com", publishedAt: "2026-12-07T09:41:00.000Z" }),
      {
        sourceName: "Vercel Blog",
        navigationMeta: { currentIndex: 0, totalCount: 57 },
      }
    );

    expect(screen.getByText("Vercel Blog")).toBeTruthy();
    expect(screen.getByText("Lee Robinson")).toBeTruthy();
    expect(screen.getByText("vercel.com")).toBeTruthy();
    expect(screen.getByText("1/57")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bài trước" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Bài tiếp" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Đóng bài đọc" })).toBeNull();
  });

  it("paginates configured RSS sources in SourcesManagerSheet (5 -> +5 -> Thu gọn)", () => {
    const manySources = Array.from({ length: 7 }, (_, idx) =>
      makeSource({
        id: `src-${idx + 1}`,
        name: `Source ${idx + 1}`,
        feedUrl: `https://example${idx + 1}.com/feed.xml`,
        domain: `example${idx + 1}.com`,
      })
    );

    render(
      <ToastProvider>
        <SourcesManagerSheet
          open={true}
          initialSources={manySources}
          onClose={vi.fn()}
          onChanged={vi.fn()}
        />
      </ToastProvider>
    );

    expect(screen.getByText("Source 5")).toBeTruthy();
    expect(screen.queryByText("Source 6")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Xem thêm (2/2 nguồn)" }));
    expect(screen.getByText("Source 6")).toBeTruthy();
    expect(screen.getByText("Source 7")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Thu gọn" }));
    expect(screen.queryByText("Source 6")).toBeNull();
  });

  it("supports TikTok-style double-tap save with bookmark burst while ignoring buttons", () => {
    const onDoubleTapSave = vi.fn();
    const item = makeItem({ id: "tt-1", title: "Double tap me", isSaved: false });
    const { container } = renderPanel(item, { onDoubleTapSave });

    const scrollBody = container.querySelector("article div.overflow-y-auto") as HTMLElement;
    const tldrEl = screen.getByText(item.tldr!);

    // Double-tapping an interactive button must NOT trigger double-tap save
    const deleteBtn = screen.getByRole("button", { name: "Xoá" });
    fireEvent.dblClick(deleteBtn);
    expect(onDoubleTapSave).not.toHaveBeenCalled();

    // Two quick taps on reading content trigger TikTok bookmark burst & stay-save
    fireEvent.click(tldrEl, { detail: 1, clientX: 160, clientY: 220 });
    fireEvent.click(tldrEl, { detail: 2, clientX: 162, clientY: 222 });

    expect(onDoubleTapSave).toHaveBeenCalledTimes(1);
    expect(onDoubleTapSave).toHaveBeenCalledWith(item);
    expect(scrollBody.parentElement?.querySelector(".animate-tiktok-save-burst")).toBeTruthy();
  });

  it("hides TL;DR heading and locks swipe-dismiss immediately after double-tap saving", () => {
    const item = makeItem();
    const onSwipeDismiss = vi.fn();
    renderPanel(item, { onSwipeDismiss });

    expect(screen.queryByRole("heading", { name: "TL;DR" })).toBeNull();
    const readerArticle = screen.getByRole("article", { name: item.title });
    const tldrEl = within(readerArticle).getByText(item.tldr!);

    fireEvent.click(tldrEl, { detail: 1, clientX: 200, clientY: 240 });
    fireEvent.click(tldrEl, { detail: 2, clientX: 200, clientY: 240 });

    // A right-to-left swipe immediately after double-tap save must not trigger dismiss on the saved article
    fireEvent.touchStart(tldrEl, { touches: [{ clientX: 260, clientY: 220 }] });
    fireEvent.touchMove(tldrEl, { touches: [{ clientX: 80, clientY: 222 }] });
    fireEvent.touchEnd(tldrEl, { changedTouches: [{ clientX: 80, clientY: 222 }] });
    expect(onSwipeDismiss).not.toHaveBeenCalled();
  });

  it("shows Đã lưu burst and saving shimmer/spinner on double-tap, waits for save API, then advances silently to the next Inbox article", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const first = makeItem({ id: "inbox-tt-1", title: "Bài đọc double tap" });
    const second = makeItem({ id: "inbox-tt-2", title: "Bài kế tiếp" });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 2, done: 0,
    };

    let resolveUpdate!: (value: { item: NewsItemDto }) => void;
    const deferredUpdate = new Promise<{ item: NewsItemDto }>((resolve) => {
      resolveUpdate = resolve;
    });
    const updateSpy = vi
      .spyOn(newsService, "updateNewsItem")
      .mockReturnValue(deferredUpdate);
    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [second],
      counts: { ...counts, saved: 1, inbox: 1, done: 1 },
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

    const readerArticle = screen.getByRole("article", { name: first.title });
    const tldrEl = within(readerArticle).getByText(first.tldr!);
    fireEvent.click(tldrEl, { detail: 1, clientX: 200, clientY: 240 });
    fireEvent.click(tldrEl, { detail: 2, clientX: 200, clientY: 240 });

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("inbox-tt-1", { isSaved: true });
    });

    // While API is in flight: stays on first article, disables save button with loading label, shows hairline shimmer
    const savingBtn = screen.getByRole("button", { name: "Đang lưu..." }) as HTMLButtonElement;
    expect(savingBtn.disabled).toBe(true);
    expect(readerArticle.getAttribute("data-save-stage")).toBe("saving");
    expect(readerArticle.querySelector(".news-save-hairline")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: first.title })).toBeTruthy();

    resolveUpdate({ item: { ...first, isSaved: true } });

    // Confirmed feedback plays briefly before Opt D advances to `second`, with no success toast
    expect(await screen.findByRole("button", { name: "Đã lưu" })).toBeTruthy();
    const secondHeading = await screen.findByRole(
      "heading",
      { level: 1, name: second.title },
      { timeout: 2000 }
    );
    expect(secondHeading).toBeTruthy();
    expect(screen.queryByText("Đã lưu bài")).toBeNull();

    // Subsequent double-tap on an already-saved article in Saved view never unsaves it
    cleanup();
    const savedOnly = makeItem({ id: "saved-stay-1", title: "Bài đã lưu sẵn", isSaved: true });
    renderPanel(savedOnly, { onToggleSave: vi.fn() });
    const savedArticle = screen.getByRole("article", { name: savedOnly.title });
    fireEvent.click(within(savedArticle).getByText(savedOnly.tldr!), { detail: 1, clientX: 200, clientY: 240 });
    fireEvent.click(within(savedArticle).getByText(savedOnly.tldr!), { detail: 2, clientX: 200, clientY: 240 });
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it("keeps counters and current article pinned while save API is pending, then updates and advances cleanly", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const first = makeItem({ id: "inbox-opt-1", title: "Bài chờ save xong" });
    const second = makeItem({ id: "inbox-opt-2", title: "Bài kế tiếp sau save" });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 2, done: 0,
    };

    let resolveUpdate!: (value: { item: NewsItemDto }) => void;
    const deferredUpdate = new Promise<{ item: NewsItemDto }>((resolve) => {
      resolveUpdate = resolve;
    });
    vi.spyOn(newsService, "updateNewsItem").mockReturnValue(deferredUpdate);
    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [second],
      counts: { ...counts, saved: 1, inbox: 1, done: 1 },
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

    const readerArticle = screen.getByRole("article", { name: first.title });
    const tldrEl = within(readerArticle).getByText(first.tldr!);
    fireEvent.click(tldrEl, { detail: 1, clientX: 200, clientY: 240 });
    fireEvent.click(tldrEl, { detail: 2, clientX: 200, clientY: 240 });

    // Before the PATCH request resolves: loading state shown, counters & article stay unchanged
    const savingBtn = screen.getByRole("button", { name: "Đang lưu..." }) as HTMLButtonElement;
    expect(savingBtn.disabled).toBe(true);
    expect(screen.getByRole("button", { name: /^Chờ xử lý\s*2$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Đã lưu\s*0$/ })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: first.title })).toBeTruthy();

    resolveUpdate({ item: { ...first, isSaved: true } });

    expect(await screen.findByRole("button", { name: /^Chờ xử lý\s*1$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Đã lưu\s*1$/ })).toBeTruthy();
    expect(
      await screen.findByRole("heading", { level: 1, name: second.title }, { timeout: 2000 })
    ).toBeTruthy();
    expect(screen.queryByText("Đã lưu bài")).toBeNull();
  });

  it("shows loading on Lưu click, advances only after save succeeds without toast, and recovers with error toast on failure", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const first = makeItem({ id: "inbox-nav-1", title: "Bài một cần lưu" });
    const second = makeItem({ id: "inbox-nav-2", title: "Bài hai chuyển mượt" });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 2, done: 0,
    };

    let rejectFirstSave!: (reason?: unknown) => void;
    const failedSave = new Promise<{ item: NewsItemDto }>((_, reject) => {
      rejectFirstSave = reject;
    });
    let resolveSecondSave!: (value: { item: NewsItemDto }) => void;
    const succeededSave = new Promise<{ item: NewsItemDto }>((resolve) => {
      resolveSecondSave = resolve;
    });
    vi.spyOn(newsService, "updateNewsItem")
      .mockReturnValueOnce(failedSave)
      .mockReturnValueOnce(succeededSave);
    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [second],
      counts: { ...counts, saved: 1, inbox: 1, done: 1 },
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

    // 1. Failed save: shows loading, clears lock cleanly on failure, shows error toast, stays on `first`
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    expect((screen.getByRole("button", { name: "Đang lưu..." }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("heading", { level: 1, name: first.title })).toBeTruthy();

    rejectFirstSave(new Error("Lỗi kết nối"));
    expect(await screen.findByText("Lỗi kết nối")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("heading", { level: 1, name: first.title })).toBeTruthy();

    // 2. Retry succeeds: stays on `first` until resolved, then Opt D transitions cleanly with 0 success toast
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    expect(screen.getByRole("button", { name: "Đang lưu..." })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: first.title })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: second.title })).toBeNull();

    resolveSecondSave({ item: { ...first, isSaved: true } });
    expect(await screen.findByRole("button", { name: "Đã lưu" })).toBeTruthy();
    expect(
      await screen.findByRole("heading", { level: 1, name: second.title }, { timeout: 2000 })
    ).toBeTruthy();
    const secondArticle = screen.getByRole("article", { name: second.title });
    expect(secondArticle.getAttribute("data-save-enter")).toBe("true");
    expect(screen.queryByText("Đã lưu bài")).toBeNull();
  });

  it("shows semantic top-right status switcher, removable filter strip with matching status border, and RSS count", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const savedItem = makeItem({ id: "saved-filter-1", title: "Bài đã lưu lọc AI", isSaved: true });
    const counts = {
      total: 10, queued: 0, processing: 0, ready: 10, partial: 0, failed: 0,
      draft: 0, unread: 3, saved: 4, savedArchived: 0, dismissed: 2, queue: 0, inbox: 4, done: 6,
    };
    const initialSources = [makeSource({ id: "s1" }), makeSource({ id: "s2", name: "Next.js Blog" })];

    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [savedItem],
      counts,
      tags: [{ tag: "ai", count: 4 }],
      duplicateTitles: {},
      hasMore: false,
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [savedItem], counts, tags: [{ tag: "ai", count: 4 }], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "saved", sort: "latest", tag: "ai", readState: "unread" }}
            initialSources={initialSources}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    // Configured RSS count is shown directly on the Left Sidebar RSS & Cron button
    const rssBtn = screen.getByRole("button", { name: "RSS & Cron (2)" });
    expect(rssBtn.textContent).toBe("2");

    // Top-right header status switcher mirrors Đã lưu emerald tone & filtered ratio
    const headerStatusBtn = screen.getByRole("button", { name: "Đang xem: Đã lưu (1/4)" });
    expect(headerStatusBtn.className).toContain("text-[var(--status-known)]");

    // Filter strip shows removable filter chips and matching status-colored left border without redundant status text
    const filterStrip = screen.getByLabelText("Bộ lọc đang bật");
    expect(filterStrip.className).toContain("border-l-[var(--status-known)]");
    expect(filterStrip.textContent).not.toContain("Đang xem");
    expect(within(filterStrip).getByRole("button", { name: "Bỏ lọc Chưa đọc" })).toBeTruthy();
    const removeAiChip = within(filterStrip).getByRole("button", { name: "Bỏ lọc #ai" });
    fireEvent.click(removeAiChip);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Bỏ lọc #ai" })).toBeNull();
    });

    // Opening header status switcher lets the owner jump straight to Chờ xử lý
    fireEvent.click(headerStatusBtn);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Chờ xử lý\s*4$/ }));
    expect(await screen.findByRole("button", { name: "Đang xem: Chờ xử lý (1/4)" })).toBeTruthy();
  });

  it("renders the NewsLogo circular CGent emblem and News wordmark in the feed header", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const item = makeItem({ id: "brand-check-1", title: "Brand check item" });
    const counts = {
      total: 1, queued: 0, processing: 0, ready: 1, partial: 0, failed: 0,
      draft: 0, unread: 1, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 1, done: 0,
    };

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [item], counts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const brandLink = screen.getByRole("link", { name: "Về CGent" });
    const markImg = brandLink.querySelector("img[data-splash-target]");
    expect(markImg).toBeTruthy();
    expect(markImg?.getAttribute("src")).toBe(NEWS_BRAND_ICON_SRC);
    const wordmark = within(brandLink).getByText("News");
    expect(wordmark.className).toContain("font-news-brand");
    expect(wordmark.textContent).not.toContain("md");
    expect(brandLink.textContent?.trim()).toBe("News");
  });

  it("shows desktop processing status and disables duplicate dismiss button while dismissing", () => {
    const duplicateItem = makeItem({
      id: "dup-loading-1",
      possibleDuplicateOfId: "orig-1",
    });
    renderPanel(duplicateItem, {
      duplicateTitle: "Bài gốc tương tự",
      isDismissing: true,
    });

    expect(screen.getAllByRole("status").some((el) => el.textContent?.includes("Đang bỏ qua..."))).toBe(true);
    const dupBtn = screen.getByRole("button", { name: "Đang bỏ qua..." }) as HTMLButtonElement;
    expect(dupBtn.disabled).toBe(true);
  });

  it("highlights freshly arrived and newly ready NewsCard items during live refresh, and applies silk stagger when switching articles on desktop", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.useFakeTimers();
    try {
      const processingItem = makeItem({
        id: "poll-1",
        title: "https://example.com/queued-link",
        ingestStatus: "processing",
        tldr: null,
        takeaways: [],
      });
      const existingReady = makeItem({ id: "keep-1", title: "Bài cũ đang có" });
      const freshlyIngested = makeItem({ id: "fresh-1", title: "Bài mới vừa về từ nguồn" });
      const resolvedProcessing: NewsItemDto = {
        ...processingItem,
        title: "Bài tóm tắt vừa hoàn tất",
        ingestStatus: "ready",
        tldr: "Tóm tắt mới hoàn thiện.",
      };

      const countsPending = {
        total: 2, queued: 0, processing: 1, ready: 1, partial: 0, failed: 0,
        draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 1, inbox: 2, done: 0,
      };
      const countsDone = {
        ...countsPending,
        total: 3, processing: 0, ready: 3, unread: 3, queue: 0, inbox: 3,
      };

      vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
        items: [freshlyIngested, resolvedProcessing, existingReady],
        counts: countsDone,
        tags: [],
        duplicateTitles: {},
        hasMore: false,
      });

      const { container } = render(
        <NuqsTestingAdapter hasMemory>
          <ToastProvider>
            <NewsFeedClient
              initialData={{
                items: [processingItem, existingReady],
                counts: countsPending,
                tags: [],
                duplicateTitles: {},
                hasMore: false,
              }}
              initialParams={{ view: "inbox", sort: "latest" }}
            />
          </ToastProvider>
        </NuqsTestingAdapter>
      );

      // 3s polling refresh on same filter brings in fresh item and completes processing item
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3050);
      });

      const freshCard = container.querySelector('[data-news-card-id="fresh-1"]');
      const readyCard = container.querySelector('[data-news-card-id="poll-1"]');
      const keptCard = container.querySelector('[data-news-card-id="keep-1"]');
      expect(freshCard?.getAttribute("data-news-fresh")).toBe("true");
      expect(freshCard?.querySelector(".news-card-arrival-wash")).toBeTruthy();
      expect(readyCard?.getAttribute("data-news-ready")).toBe("true");
      expect(readyCard?.querySelector(".news-card-arrival-wash")).toBeTruthy();
      expect(keptCard?.getAttribute("data-news-fresh")).toBeNull();

      // Clicking another article on desktop runs Editorial Silk stagger inside NewsReaderPanel
      fireEvent.click(screen.getByRole("button", { name: resolvedProcessing.title }));
      const switchedReader = screen.getByRole("article", { name: resolvedProcessing.title });
      expect(switchedReader.getAttribute("data-save-enter")).toBe("true");
      expect(switchedReader.className).not.toContain("animate-in");
      expect(switchedReader.querySelector(".news-article-body-blocks")).toBeTruthy();

      // Clearing data-save-enter after SAVE_ENTER_CLEAR_MS must not retroactively add animate-in/fade-in
      await act(async () => {
        await vi.advanceTimersByTimeAsync(520);
      });
      expect(switchedReader.getAttribute("data-save-enter")).toBeNull();
      expect(switchedReader.className).not.toContain("animate-in");

      // Arrival highlights clean up automatically after ARRIVAL_HIGHLIGHT_MS
      await act(async () => {
        await vi.advanceTimersByTimeAsync(900);
      });
      expect(
        container.querySelector('[data-news-card-id="fresh-1"]')?.getAttribute("data-news-fresh")
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses Option 1 static frame, top hairline shimmer, and horizontal next-post entrance on desktop dismiss", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const first = makeItem({
      id: "dup-desktop-1",
      title: "Bài trùng lặp 1",
      possibleDuplicateOfId: "orig-1",
    });
    const second = makeItem({ id: "dup-desktop-2", title: "Bài tiếp theo desktop" });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 2, done: 0,
    };

    let resolveDismiss!: (value: { item: NewsItemDto }) => void;
    const pendingDismiss = new Promise<{ item: NewsItemDto }>((resolve) => {
      resolveDismiss = resolve;
    });
    vi.spyOn(newsService, "updateNewsItem").mockReturnValue(pendingDismiss);
    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [second],
      counts: { ...counts, inbox: 1, dismissed: 1, done: 1 },
      tags: [],
      duplicateTitles: {},
      hasMore: false,
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [first, second],
              counts,
              tags: [],
              duplicateTitles: { "orig-1": "Bài gốc đã có" },
              hasMore: false,
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Bỏ qua bài này" }));

    const firstArticle = screen.getByRole("article", { name: first.title });
    expect(firstArticle.getAttribute("data-dismiss-stage")).toBe("dismissing");
    expect(firstArticle.querySelector(".news-dismiss-hairline")).toBeTruthy();
    expect(screen.getAllByRole("status").some((el) => el.textContent?.includes("Đang bỏ qua..."))).toBe(true);
    expect((screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement).disabled).toBe(true);

    resolveDismiss({ item: { ...first, reviewStatus: "dismissed", isSaved: false } });

    const secondHeading = await screen.findByRole(
      "heading",
      { level: 1, name: second.title },
      { timeout: 2000 }
    );
    expect(secondHeading).toBeTruthy();
    const secondArticle = screen.getByRole("article", { name: second.title });
    expect(secondArticle.getAttribute("data-dismiss-enter")).toBe("true");
    expect(screen.queryByText("Đã bỏ qua bài")).toBeNull();
  });

  it("centers the empty inbox state across the workspace on desktop and inside the scroll pane on mobile", () => {
    const emptyCounts = {
      total: 0, queued: 0, processing: 0, ready: 0, partial: 0, failed: 0,
      draft: 0, unread: 0, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 0, done: 0,
    };

    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const { rerender } = render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [], counts: emptyCounts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const desktopListSection = screen.getByLabelText("Danh sách tin");
    expect(desktopListSection.className).toContain("flex-1");
    expect(desktopListSection.className).not.toContain("xl:w-120");
    const emptyHeading = screen.getByRole("heading", { level: 2, name: "Hộp đã trống" });
    const emptyWrapper = emptyHeading.parentElement as HTMLElement;
    expect(emptyWrapper.className).toContain("flex-1");
    expect(emptyWrapper.className).toContain("justify-center");
    expect(emptyWrapper.className).toContain("items-center");
    expect(emptyWrapper.parentElement?.className).toContain("flex-col");

    // Re-check mobile (< xl) preserves vertical centering inside list pane
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    rerender(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{ items: [], counts: emptyCounts, tags: [], duplicateTitles: {}, hasMore: false }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    expect(screen.getByRole("heading", { level: 2, name: "Hộp đã trống" }).parentElement?.className).toContain(
      "justify-center"
    );
  });

  it("supports personalNote and inline summary editing in NewsReaderPanel when handlers are provided", async () => {
    const item = makeItem({ personalNote: "Ghi chú cũ" });
    const onUpdateNote = vi.fn(async () => {});
    const onUpdateSummary = vi.fn(async () => {});

    renderPanel(item, { onUpdateNote, onUpdateSummary });

    const noteInput = screen.getByLabelText("Ghi chú cá nhân") as HTMLTextAreaElement;
    fireEvent.change(noteInput, { target: { value: "Ghi chú mới cho RAG" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu ghi chú" }));
    await waitFor(() => {
      expect(onUpdateNote).toHaveBeenCalledWith(item, "Ghi chú mới cho RAG");
    });

    fireEvent.click(screen.getByRole("button", { name: "Thao tác khác" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sửa tóm tắt" }));
    const titleInput = screen.getByLabelText("Tiêu đề") as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "Tiêu đề đã sửa gọn" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu tóm tắt" }));
    await waitFor(() => {
      expect(onUpdateSummary).toHaveBeenCalledWith(item, {
        title: "Tiêu đề đã sửa gọn",
        tldr: item.tldr,
        takeaways: item.takeaways,
      });
    });
  });

  it("appends next page via cursor pagination and supports Đánh dấu đã đọc", async () => {
    const item1 = makeItem({ id: "news-1", title: "Tin 1" });
    const item2 = makeItem({ id: "news-2", title: "Tin 2" });
    const item3 = makeItem({ id: "news-3", title: "Tin 3" });
    const counts = {
      total: 3, queued: 0, processing: 0, ready: 3, partial: 0, failed: 0,
      draft: 0, unread: 3, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 3, done: 0,
    };

    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const fetchSpy = vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [item3],
      counts,
      tags: [],
      duplicateTitles: {},
      hasMore: false,
      nextCursor: null,
    });
    const markReadSpy = vi.spyOn(newsService, "markNewsItemsAsRead").mockResolvedValue({ updated: 3 });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [item1, item2],
              counts,
              tags: [],
              duplicateTitles: {},
              hasMore: true,
              nextCursor: "news-2",
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Tải thêm" }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(expect.objectContaining({ cursor: "news-2" }));
    });
    expect(await screen.findByText("Tin 3")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Đánh dấu đã đọc" }));
    await waitFor(() => {
      expect(markReadSpy).toHaveBeenCalled();
    });
  });

  it("supports bulk selection triage, filter sheet source/status chips, and keyboard shortcuts", async () => {
    const item1 = makeItem({ id: "bulk-1", title: "Bài bulk một", readState: "unread" });
    const item2 = makeItem({ id: "bulk-2", title: "Bài bulk hai", readState: "unread" });
    const counts = {
      total: 2, queued: 0, processing: 0, ready: 2, partial: 0, failed: 0,
      draft: 0, unread: 2, saved: 0, savedArchived: 0, dismissed: 0, queue: 0, inbox: 2, done: 0,
    };
    const sources: NewsSourceDto[] = [
      {
        id: "src-1",
        name: "Anthropic Blog",
        feedUrl: "https://anthropic.com/rss.xml",
        domain: "anthropic.com",
        enabled: true,
        fetchIntervalDays: 1,
        fetchHour: 9,
        itemCount: 2,
        lastError: null,
        lastFetchedAt: null,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ];

    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const fetchSpy = vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [item1, item2],
      counts,
      tags: [],
      duplicateTitles: {},
      hasMore: false,
      nextCursor: null,
    });
    const bulkSpy = vi
      .spyOn(newsService, "bulkNewsAction")
      .mockResolvedValue({ affectedCount: 2 });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [item1, item2],
              counts,
              tags: [],
              duplicateTitles: {},
              hasMore: false,
              nextCursor: null,
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
            initialSources={sources}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    // Toggle bulk selection mode, select all visible items, click bulk Save
    fireEvent.click(screen.getByRole("button", { name: "Chọn nhiều" }));
    const bulkRegion = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    fireEvent.click(within(bulkRegion).getByRole("button", { name: "Chọn tất cả" }));
    fireEvent.click(within(bulkRegion).getByRole("button", { name: "Lưu" }));

    await waitFor(() => {
      expect(bulkSpy).toHaveBeenCalledWith(["bulk-1", "bulk-2"], "save");
    });

    // Open Filter sheet and exercise source filter + ingestStatus + 3-way sort cycle
    fireEvent.click(screen.getByRole("button", { name: "Lọc" }));
    fireEvent.click(screen.getByRole("button", { name: "Anthropic Blog" }));
    fireEvent.click(screen.getByRole("button", { name: "Chưa phân tích" }));
    fireEvent.click(screen.getByRole("button", { name: "Mới nhất" }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceId: "src-1",
          ingestStatus: "partial",
          sort: "published_desc",
        })
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Đóng bộ lọc" }));

    // Keyboard shortcuts: '?' toggles shortcuts modal, '/' focuses search input
    fireEvent.keyDown(window, { key: "?" });
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Phím tắt News")).toBeTruthy();
    fireEvent.keyDown(window, { key: "?" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    const searchInput = screen.getByLabelText("Tìm kiếm bài tin");
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(searchInput);
  });

  it("sends saveImmediately and forceDeep switches when toggled in QuickPasteDialog", async () => {
    const queuedItem = makeItem({ id: "news-sw", domain: "github.com" });
    const ingestSpy = vi
      .spyOn(newsService, "ingestNewsUrl")
      .mockResolvedValue({ status: "queued", item: queuedItem, jobId: "job-sw" });

    render(
      <QuickPasteDialog open={true} onClose={vi.fn()} onIngested={vi.fn()} />
    );

    fireEvent.change(screen.getByLabelText("Danh sách URL"), {
      target: { value: "https://github.com/vercel/next.js" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "Lưu thẳng vào Đã lưu" }));
    fireEvent.click(screen.getByRole("switch", { name: "Đọc sâu (forceDeep)" }));
    fireEvent.click(screen.getByRole("button", { name: "Đưa vào hàng đợi" }));

    await waitFor(() => {
      expect(ingestSpy).toHaveBeenCalledWith({
        url: "https://github.com/vercel/next.js",
        origin: "manual",
        saveImmediately: true,
        forceDeep: true,
      });
    });
  });

  it("renders summaryMeta blocks and triggers resummarize preset menu without adding desktop Send-to-Lesson button", () => {
    const onResummarize = vi.fn();
    const richItem = makeItem({
      isSaved: true,
      summaryMeta: {
        whyItMatters: "Giảm độ trễ TTFT trên Vercel Functions.",
        caveats: ["Chỉ hỗ trợ Fluid Compute trên Node 22."],
        codeOrCommands: [{ label: "Upgrade", language: "bash", code: "yarn add next@16" }],
        signalLevel: "high",
        preset: "deep_technical",
      },
    });
    render(
      <NewsReaderPanel
        item={richItem}
        onToggleRead={vi.fn()}
        onToggleSave={vi.fn()}
        onDismiss={vi.fn()}
        onDelete={vi.fn()}
        onUpdateTags={vi.fn(async () => {})}
        onOpenExternal={vi.fn()}
        onResummarize={onResummarize}
      />
    );

    expect(screen.getByText("youtube.com")).toBeTruthy();
    expect(screen.queryByText("via Captions")).toBeNull();
    expect(screen.getByText("Giảm độ trễ TTFT trên Vercel Functions.")).toBeTruthy();
    expect(screen.getByText("Chỉ hỗ trợ Fluid Compute trên Node 22.")).toBeTruthy();
    expect(screen.getByText("yarn add next@16")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hỏi Cbot" })).toBeNull();
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
    expect(screen.queryByText("Mở nguồn gốc")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thao tác khác" }));
    expect(screen.queryByRole("menuitem", { name: /Đưa vào Lesson/i })).toBeNull();

    fireEvent.click(screen.getByRole("menuitem", { name: /Tóm tắt lại/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Đào sâu kỹ thuật/i }));
    expect(onResummarize).toHaveBeenCalledWith(richItem, "deep_technical");
  });

  it("collapses header search to an icon by default, blurs keyboard on close/Escape/outside tap, and renders combined worker + active job pill next to search", () => {
    const onSearchChange = vi.fn();
    const onSelectView = vi.fn();
    const onCheckWorkerHealth = vi.fn();
    const counts = {
      total: 2,
      queued: 1,
      processing: 1,
      ready: 2,
      partial: 0,
      failed: 0,
      draft: 0,
      unread: 2,
      saved: 1,
      savedArchived: 0,
      dismissed: 0,
      queue: 2,
      inbox: 2,
      done: 0,
    };

    const { rerender } = render(
      <NewsFeedHeader
        isInert={false}
        view="inbox"
        counts={counts}
        fallbackCount={2}
        filteredCount={2}
        hasActiveFilter={false}
        q=""
        activeJobsCount={0}
        onCheckWorkerHealth={onCheckWorkerHealth}
        onSelectView={onSelectView}
        onSearchChange={onSearchChange}
      />
    );

    const searchInput = screen.getByLabelText("Tìm kiếm bài tin") as HTMLInputElement;
    const pill = searchInput.closest("[data-expanded]") as HTMLElement;
    expect(pill.dataset.expanded).toBe("false");
    expect(screen.queryByRole("button", { name: "Đóng tìm kiếm" })).toBeNull();

    // Idle worker health button sits next to search and checks health on click
    fireEvent.click(screen.getByRole("button", { name: "Worker Chưa rõ" }));
    expect(onCheckWorkerHealth).toHaveBeenCalledTimes(1);

    // Clicking the collapsed search icon expands the pill and focuses the input
    fireEvent.click(searchInput.closest("label") as HTMLElement);
    expect(pill.dataset.expanded).toBe("true");
    expect(document.activeElement).toBe(searchInput);

    // Clicking close ('Đóng tìm kiếm') blurs input (dismisses keyboard) and collapses pill
    fireEvent.click(screen.getByRole("button", { name: "Đóng tìm kiếm" }));
    expect(pill.dataset.expanded).toBe("false");
    expect(document.activeElement).not.toBe(searchInput);

    // Outside pointerdown blurs input and collapses when empty
    fireEvent.click(searchInput.closest("label") as HTMLElement);
    expect(document.activeElement).toBe(searchInput);
    fireEvent.pointerDown(document.body);
    expect(pill.dataset.expanded).toBe("false");
    expect(document.activeElement).not.toBe(searchInput);

    // Active query + active jobs: pill stays visible on blur, Escape/X blurs input, and job pill opens queue
    fireEvent.focus(searchInput);
    rerender(
      <NewsFeedHeader
        isInert={false}
        view="inbox"
        counts={counts}
        fallbackCount={2}
        filteredCount={1}
        hasActiveFilter={true}
        q="agent"
        activeJobsCount={2}
        onCheckWorkerHealth={onCheckWorkerHealth}
        onSelectView={onSelectView}
        onSearchChange={onSearchChange}
      />
    );

    const jobBtn = screen.getByRole("button", { name: /2 link đang tóm tắt · Xem hàng đợi/ });
    fireEvent.click(jobBtn);
    expect(onSelectView).toHaveBeenCalledWith("queue");

    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(onSearchChange).toHaveBeenCalledWith("");
    expect(document.activeElement).not.toBe(searchInput);
  });

  it("renders quick Topic filter strip on NewsFeedClient when sources have defaultTopicSlug and filters feed in 1 tap", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const nextItem = makeItem({ id: "n-next", title: "Next.js 16.5 Release", sourceId: "s-next" });
    const aiItem = makeItem({ id: "n-ai", title: "OpenAI Agent SDK", sourceId: "s-ai" });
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
    const sources: NewsSourceDto[] = [
      {
        id: "s-next",
        name: "Release notes from next.js",
        feedUrl: "https://github.com/vercel/next.js/releases.atom",
        domain: "github.com",
        defaultTopicSlug: "nextjs",
        enabled: true,
        fetchIntervalDays: 1,
        fetchHour: 7,
        itemCount: 1,
        lastFetchedAt: null,
        lastError: null,
        createdAt: "2026-12-07T00:00:00.000Z",
        updatedAt: "2026-12-07T00:00:00.000Z",
      },
      {
        id: "s-ai",
        name: "OpenAI News",
        feedUrl: "https://openai.com/news/rss.xml",
        domain: "openai.com",
        defaultTopicSlug: "ai-agent",
        enabled: true,
        fetchIntervalDays: 1,
        fetchHour: 7,
        itemCount: 1,
        lastFetchedAt: null,
        lastError: null,
        createdAt: "2026-12-07T00:00:00.000Z",
        updatedAt: "2026-12-07T00:00:00.000Z",
      },
    ];
    const fetchSpy = vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [nextItem],
      counts,
      tags: [],
      duplicateTitles: {},
      hasMore: false,
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [nextItem, aiItem],
              counts,
              tags: [],
              duplicateTitles: {},
              hasMore: false,
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
            initialSources={sources}
            initialTopics={[
              { slug: "nextjs", title: "Next.js" },
              { slug: "ai-agent", title: "Ai Agent" },
            ]}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const quickStrip = screen.getByRole("group", { name: "Lọc nhanh theo Topic nguồn" });
    expect(within(quickStrip).getByRole("button", { name: "Tất cả" })).toBeTruthy();
    fireEvent.click(within(quickStrip).getByRole("button", { name: "Next.js" }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ topicSlug: "nextjs", view: "inbox" })
      );
    });
    expect(await screen.findByRole("button", { name: "Bỏ lọc Topic: Next.js" })).toBeTruthy();

    fireEvent.click(within(quickStrip).getByRole("button", { name: "Tất cả" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Bỏ lọc Topic: Next.js" })).toBeNull();
    });
  });

  it("renders Tín hiệu cao & #topic badges on NewsCard, keeps list cards swipe-free while preserving quick buttons, and surfaces 1-tap Đưa vào Lesson + drawer prev/next navigation", () => {
    const highItem = makeItem({
      id: "sig-high",
      isSaved: true,
      ingestStatus: "ready",
      summaryMeta: {
        signalLevel: "high",
        caveats: [],
        codeOrCommands: [],
      },
    });
    const onQuickSave = vi.fn();
    const onQuickDismiss = vi.fn();
    const onSelect = vi.fn();

    render(
      <NewsCard
        item={highItem}
        topicBadge={{ slug: "nextjs", title: "Next.js" }}
        onQuickSave={onQuickSave}
        onQuickDismiss={onQuickDismiss}
        onSelect={onSelect}
      />
    );

    expect(screen.getByLabelText("Tín hiệu cao")).toBeTruthy();
    expect(screen.getAllByText("#Next.js").length).toBeGreaterThan(0);

    const article = screen.getByRole("article");
    expect(article.getAttribute("data-swipe-card")).toBeNull();

    // Horizontal touch swipes on list card do not trigger save/dismiss
    fireEvent.touchStart(article, { touches: [{ identifier: 1, clientX: 20, clientY: 30 }] });
    fireEvent.touchMove(article, { touches: [{ identifier: 1, clientX: 120, clientY: 32 }] });
    fireEvent.touchEnd(article, { changedTouches: [{ identifier: 1, clientX: 120, clientY: 32 }] });
    expect(onQuickSave).not.toHaveBeenCalled();

    fireEvent.touchStart(article, { touches: [{ identifier: 2, clientX: 140, clientY: 30 }] });
    fireEvent.touchMove(article, { touches: [{ identifier: 2, clientX: 30, clientY: 32 }] });
    fireEvent.touchEnd(article, { changedTouches: [{ identifier: 2, clientX: 30, clientY: 32 }] });
    expect(onQuickDismiss).not.toHaveBeenCalled();

    // Tapping the card opens detail; desktop hover quick buttons still work
    fireEvent.click(article);
    expect(onSelect).toHaveBeenCalledWith(highItem);
    fireEvent.click(screen.getByRole("button", { name: /Bỏ lưu/i }));
    expect(onQuickSave).toHaveBeenCalledWith(highItem);
    fireEvent.click(screen.getByRole("button", { name: /Bỏ qua/i }));
    expect(onQuickDismiss).toHaveBeenCalledWith(highItem);

    cleanup();

    const onSendToLesson = vi.fn();
    renderPanel(highItem, {
      sourceName: "Next.js Blog",
      onSendToLesson,
      navigationMeta: {
        currentIndex: 0,
        totalCount: 57,
      },
    });

    expect(screen.getByText("Next.js Blog")).toBeTruthy();
    expect(screen.getByText("1/57")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bài trước" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Bài tiếp" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Đóng bài đọc" })).toBeNull();

    expect(screen.queryByRole("button", { name: "Hỏi Cbot" })).toBeNull();
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
    expect(screen.queryByText("Mở nguồn gốc")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thao tác khác" }));
    expect(screen.getByRole("menuitem", { name: "Mở nguồn gốc" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Publish" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Đưa vào Lesson" }));
    expect(onSendToLesson).toHaveBeenCalledWith(highItem);
  });

  it("supports quick card dismiss with Hoàn tác Undo toast and topicCounts badges on NewsTopicQuickStrip", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const item1 = makeItem({
      id: "u-1",
      triageVersion: 0,
      title: "Bài cần lọc nhanh",
      sourceId: "src-next",
    });
    const item2 = makeItem({ id: "u-2", title: "Bài kế tiếp", sourceId: "src-next" });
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
    const undoSpy = vi.spyOn(newsService, "manageNews").mockResolvedValue({ affectedCount: 1 });
    const updateSpy = vi
      .spyOn(newsService, "updateNewsItem")
      .mockImplementation(async (_id, patch) => ({
        undoIds: ["undo-id"],
        item: { ...item1, ...patch } as NewsItemDto,
      }));
    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [item2],
      counts,
      tags: [],
      topicCounts: { nextjs: 2 },
      duplicateTitles: {},
      hasMore: false,
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [item1, item2],
              counts,
              tags: [],
              topicCounts: { nextjs: 2 },
              duplicateTitles: {},
              hasMore: false,
            }}
            initialParams={{ view: "inbox", sort: "latest" }}
            initialSources={[
              {
                id: "src-next",
                name: "Next.js Blog",
                feedUrl: "https://nextjs.org/feed.xml",
                domain: "nextjs.org",
                enabled: true,
                fetchIntervalDays: 1,
                fetchHour: 0,
                itemCount: 2,
                lastFetchedAt: null,
                lastError: null,
                defaultTopicSlug: "nextjs",
                createdAt: "2026-12-07T00:00:00.000Z",
                updatedAt: "2026-12-07T00:00:00.000Z",
              },
            ]}
            initialTopics={[{ slug: "nextjs", title: "Next.js" }]}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    const quickStrip = screen.getByRole("group", { name: "Lọc nhanh theo Topic nguồn" });
    expect(within(quickStrip).getByRole("button", { name: /Next\.js\s*2/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: `Bỏ qua ${item1.title}` }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("u-1", {
        versions: { "u-1": 0 },
        undoable: true,
        reviewStatus: "dismissed",
        isSaved: false,
      });
    });

    const undoBtn = await screen.findByRole("button", { name: "Hoàn tác" });
    fireEvent.click(undoBtn);

    await waitFor(() => {
      expect(undoSpy).toHaveBeenCalledWith({ action: "undo", ids: ["undo-id"] });
    });
  });
});
