// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { EnqueueNewsResult } from "@/lib/news/ingest";
import type { NewsItemDto } from "@/lib/news/schemas";
import { NEWS_BRAND_ICON_SRC } from "@/lib/pwa/brand-assets";
import * as newsService from "@/logic/news/newsService";
import { ShareTargetClient } from "@/components/news/ShareTargetClient";

function makeNewsItem(overrides: Partial<NewsItemDto> = {}): NewsItemDto {
  return {
    id: "news-1",
    slug: null,
    sourceUrl: "https://youtube.com/watch?v=abc",
    canonicalUrl: "https://youtube.com/watch?v=abc",
    domain: "youtube.com",
    platform: "youtube",
    origin: "share",
    sourceId: null,
    title: "Test video",
    author: null,
    thumbnailUrl: null,
    tldr: "Test summary",
    takeaways: [],
    tags: [],
    personalNote: null,
    ingestStatus: "ready",
    reviewStatus: "draft",
    readState: "unread",
    isSaved: false,
    extractionMethod: "article",
    extractionError: null,
    possibleDuplicateOfId: null,
    publishedAt: null,
    dismissedAt: null,
    archivedAt: null,
    compactSummary: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeResult(overrides: Partial<EnqueueNewsResult> = {}): EnqueueNewsResult {
  return {
    status: "queued",
    item: makeNewsItem(),
    jobId: "job-1",
    ...overrides,
  };
}

describe("ShareTargetClient", () => {
  beforeEach(() => {
    vi.spyOn(window, "close").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it("shows spinner while ingesting", () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockReturnValue(new Promise(() => {}));
    render(<ShareTargetClient url="https://youtube.com/watch?v=abc" />);
    expect(screen.getByText(/Đang thêm vào hàng đợi/i)).toBeTruthy();
  });

  it("calls ingestNewsUrl with origin=share", async () => {
    const spy = vi
      .spyOn(newsService, "ingestNewsUrl")
      .mockResolvedValue(makeResult());
    render(<ShareTargetClient url="https://youtube.com/watch?v=abc" />);
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith({
        url: "https://youtube.com/watch?v=abc",
        origin: "share",
      })
    );
  });

  it("shows success state after resolve", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValue(makeResult());
    render(<ShareTargetClient url="https://youtube.com/watch?v=abc" />);
    await waitFor(() =>
      expect(screen.getByText(/Đã thêm vào hàng đợi/i)).toBeTruthy()
    );
    expect(screen.getByRole("link", { name: /Mở ngay/i })).toBeTruthy();
  });

  it("shows duplicate message when status=duplicate", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValue(
      makeResult({ status: "duplicate", jobId: undefined })
    );
    render(<ShareTargetClient url="https://youtube.com/watch?v=abc" />);
    await waitFor(() =>
      expect(screen.getByText(/đã có trong hàng đợi/i)).toBeTruthy()
    );
  });

  it("closes the window shortly after saving instead of navigating to /news", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValue(makeResult());
    render(<ShareTargetClient url="https://youtube.com/watch?v=abc" />);
    await waitFor(() => expect(screen.getByText(/Đã thêm/i)).toBeTruthy());

    await waitFor(() => expect(window.close).toHaveBeenCalledTimes(1), { timeout: 1500 });
  });

  it("shows the Back hint when the browser refuses to close the window", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValue(makeResult());
    render(<ShareTargetClient url="https://youtube.com/watch?v=abc" />);

    expect(await screen.findByText(/vuốt Back để quay lại/i, {}, { timeout: 2000 })).toBeTruthy();
  });

  it("does not try to close the window when saving fails", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockRejectedValue(new Error("Lỗi mạng"));
    render(<ShareTargetClient url="https://youtube.com/watch?v=abc" />);
    await waitFor(() => expect(screen.getByText(/Lỗi mạng/i)).toBeTruthy());

    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(window.close).not.toHaveBeenCalled();
  });

  it("shows error state on reject with retry button", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockRejectedValue(
      new Error("Domain không được phép")
    );
    render(<ShareTargetClient url="https://evil.com/page" />);
    await waitFor(() =>
      expect(screen.getByText(/Domain không được phép/i)).toBeTruthy()
    );
    expect(screen.getByRole("button", { name: /Thử lại/i })).toBeTruthy();
  });

  it("renders the CGent brand orbit stage, TikTok handle context, and equalizer while loading", () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockReturnValue(new Promise(() => {}));
    const { container } = render(
      <ShareTargetClient
        url="https://www.tiktok.com/@hudesign/video/7709495044721462536"
        text="Mẹo thiết kế UI tối giản https://www.tiktok.com/@hudesign/video/7709495044721462536"
      />
    );
    expect(container.querySelector(".share-brand-surface")).toBeTruthy();
    expect(container.querySelector(".share-orbit-beam")).toBeTruthy();
    expect(container.querySelector(`img[src='${NEWS_BRAND_ICON_SRC}']`)).toBeTruthy();
    expect(container.querySelector(".share-eq")).toBeTruthy();
    expect(screen.getByText("TikTok · @hudesign")).toBeTruthy();
    expect(screen.getByText("Mẹo thiết kế UI tối giản")).toBeTruthy();
    expect(screen.getByText("Đang lưu…")).toBeTruthy();
    expect(screen.getByText("Đang thêm vào hàng đợi…")).toBeTruthy();
  });

  it("shows TikTok photo label for /photo/ links and TikTok return hint on success", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValue(makeResult());
    render(
      <ShareTargetClient url="https://www.tiktok.com/@trihuynh.dev2026/photo/7712881150922247445" />
    );
    expect(screen.getByText("Bài ảnh TikTok · @trihuynh.dev2026")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByText(/Quay lại TikTok được ngay/i)).toBeTruthy()
    );
  });

  it("retries when clicking retry button", async () => {
    let callCount = 0;
    const spy = vi
      .spyOn(newsService, "ingestNewsUrl")
      .mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          throw new Error("Lỗi mạng");
        }
        return makeResult();
      });

    render(<ShareTargetClient url="https://youtube.com/watch?v=xyz" />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Thử lại/i })).toBeTruthy()
    );

    fireEvent.click(screen.getByRole("button", { name: /Thử lại/i }));

    await waitFor(() =>
      expect(screen.getByText(/Đã thêm vào hàng đợi/i)).toBeTruthy()
    );
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("cancels auto-close on dock interaction, saves quick personalNote + tags, and enters opening state on Mở ngay", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValue(
      makeResult({ item: makeNewsItem({ id: "shared-item-99", tags: [] }) })
    );
    const updateSpy = vi
      .spyOn(newsService, "updateNewsItem")
      .mockResolvedValue({ item: makeNewsItem({ id: "shared-item-99" }) });

    render(<ShareTargetClient url="https://nextjs.org/blog/next-16" />);
    const noteToggle = await screen.findByRole("button", { name: /\+ Ghi chú \/ Tag/i });

    // Interacting with the dock cancels the 700ms window.close() timer
    fireEvent.pointerDown(noteToggle);
    fireEvent.click(noteToggle);

    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(window.close).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Ghi chú nhanh"), {
      target: { value: "Xem phần proxy.ts" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Tin mới" }));
    fireEvent.change(screen.getByLabelText("Thêm tag"), {
      target: { value: "#nextjs" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu ghi chú" }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("shared-item-99", {
        personalNote: "Xem phần proxy.ts",
        tags: ["tin-moi", "nextjs"],
      });
    });
    expect(await screen.findByText(/Đã đính kèm vào bài tin/i)).toBeTruthy();

    const openLink = screen.getByRole("link", { name: "Mở ngay" });
    openLink.addEventListener("click", (ev) => ev.preventDefault());
    fireEvent.click(openLink);
    expect(screen.getByRole("heading", { name: "Đang mở News…" })).toBeTruthy();
  });

  it("recognizes YouTube Shorts, channel handles, Facebook/Instagram Reels, and strips share tracking params", async () => {
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValue(makeResult());

    const { container, unmount } = render(
      <ShareTargetClient
        url="https://www.youtube.com/shorts/dQw4w9WgXcQ?si=track123&feature=share"
        title="React Compiler in 60s - YouTube"
      />
    );

    expect(screen.getByText("Lưu từ YouTube")).toBeTruthy();
    expect(screen.getByText("React Compiler in 60s")).toBeTruthy();
    expect(screen.getByText("youtube.com/shorts/dQw4w9WgXcQ")).toBeTruthy();

    await waitFor(() =>
      expect(container.querySelector(".share-dock-hairline-drain")).toBeTruthy()
    );
    expect(container.querySelector(".share-confirm-ring")).toBeTruthy();

    fireEvent.pointerDown(container.querySelector(".share-glass-dock")!);
    expect(container.querySelector(".share-dock-hairline-done")).toBeTruthy();
    unmount();

    render(
      <ShareTargetClient
        url="https://www.facebook.com/reel/987654321?fbclid=IwAR0abc&utm_source=fb"
      />
    );
    expect(screen.getByText("Lưu từ Facebook")).toBeTruthy();
    expect(screen.getByText("Facebook Reel")).toBeTruthy();
    expect(screen.getByText("facebook.com/reel/987654321")).toBeTruthy();
  });

  it("pauses auto-close for an unfollowed TikTok channel and lets the Owner pick video-only or follow source", async () => {
    const profile = {
      handle: "@trihuynh.dev2026",
      profileUrl: "https://www.tiktok.com/@trihuynh.dev2026",
      existingSourceId: null,
      existingSourceName: null,
      existingSourceEnabled: false,
      existingAutoDeepSummarize: false,
    };
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValue(
      makeResult({
        item: makeNewsItem({ platform: "tiktok", domain: "tiktok.com" }),
        tiktokProfile: profile,
      })
    );
    const followSpy = vi
      .spyOn(newsService, "followTikTokNewsSource")
      .mockResolvedValue({ source: null, alreadyExists: false });

    render(<ShareTargetClient url="https://vt.tiktok.com/ZSrABC123/" />);

    const followBtn = await screen.findByRole("button", {
      name: /\+ Cả kênh @trihuynh\.dev2026/i,
    });
    expect(screen.getByText("TikTok · @trihuynh.dev2026")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Chỉ video này" })).toBeTruthy();

    // Auto-close must stay paused while the Owner is deciding
    await new Promise((resolve) => setTimeout(resolve, 850));
    expect(window.close).not.toHaveBeenCalled();

    fireEvent.click(followBtn);
    await waitFor(() => expect(followSpy).toHaveBeenCalledWith(profile));
    expect(await screen.findByText(/Đã lưu & tự động theo dõi @trihuynh\.dev2026/i)).toBeTruthy();
    await waitFor(() => expect(window.close).toHaveBeenCalledTimes(1), { timeout: 1500 });
  });

  it("closes immediately on 'Chỉ video này' without creating a source, and auto-closes when already followed", async () => {
    const unfollowed = {
      handle: "@trihuynh.dev2026",
      profileUrl: "https://www.tiktok.com/@trihuynh.dev2026",
      existingSourceId: null,
      existingSourceName: null,
      existingSourceEnabled: false,
      existingAutoDeepSummarize: false,
    };
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValueOnce(
      makeResult({ tiktokProfile: unfollowed })
    );
    const followSpy = vi.spyOn(newsService, "followTikTokNewsSource");

    const { unmount } = render(
      <ShareTargetClient url="https://www.tiktok.com/@trihuynh.dev2026/video/7718460272641379604" />
    );
    const videoOnlyBtn = await screen.findByRole("button", { name: "Chỉ video này" });
    fireEvent.click(videoOnlyBtn);
    expect(window.close).toHaveBeenCalledTimes(1);
    expect(followSpy).not.toHaveBeenCalled();
    unmount();

    vi.mocked(window.close).mockClear();
    vi.spyOn(newsService, "ingestNewsUrl").mockResolvedValueOnce(
      makeResult({
        tiktokProfile: {
          ...unfollowed,
          existingSourceId: "src-1",
          existingSourceName: "TikTok @trihuynh.dev2026",
          existingSourceEnabled: true,
          existingAutoDeepSummarize: true,
        },
      })
    );
    render(
      <ShareTargetClient url="https://www.tiktok.com/@trihuynh.dev2026/video/7718460272641379604" />
    );
    expect(await screen.findByText(/Đang tự động theo dõi @trihuynh\.dev2026/i)).toBeTruthy();
    await waitFor(() => expect(window.close).toHaveBeenCalledTimes(1), { timeout: 1500 });
  });
});
