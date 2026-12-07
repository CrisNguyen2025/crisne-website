// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { NewsCountsDto, NewsItemDto } from "@/lib/news/schemas";
import { consumeRoadmapRefreshPending } from "@/lib/roadmap/pending-write";
import { ToastProvider } from "@/components/ui/toast";
import { NewsCompactCard } from "@/components/news/NewsCompactCard";
import { NewsFeedClient } from "@/components/news/NewsFeedClient";
import { ProcessNewsSheet } from "@/components/news/ProcessNewsSheet";
import * as newsService from "@/logic/news/newsService";
import * as roadmapService from "@/logic/roadmap/roadmapService";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
    title,
    target,
    rel,
    onClick,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
    title?: string;
    target?: string;
    rel?: string;
    onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  }) => (
    <a href={href} className={className} title={title} target={target} rel={rel} onClick={onClick}>
      {children}
    </a>
  ),
}));

function makeSavedItem(overrides: Partial<NewsItemDto> = {}): NewsItemDto {
  return {
    id: "sv-1",
    slug: null,
    sourceUrl: "https://anthropic.com/contextual-rag",
    canonicalUrl: "https://anthropic.com/contextual-rag",
    domain: "anthropic.com",
    platform: "article",
    origin: "share",
    sourceId: null,
    title: "Contextual Retrieval Guide",
    author: "Anthropic",
    thumbnailUrl: null,
    tldr: "Gắn tiền tố ngữ cảnh vào từng chunk trước khi index.",
    takeaways: ["**Contextual** embeddings giảm lỗi miss chunk."],
    tags: ["rag", "ai"],
    personalNote: null,
    ingestStatus: "ready",
    reviewStatus: "published",
    readState: "read",
    isSaved: true,
    extractionMethod: "article",
    extractionError: null,
    possibleDuplicateOfId: null,
    publishedAt: "2026-11-25T08:00:00.000Z",
    dismissedAt: null,
    archivedAt: null,
    compactSummary: null,
    createdAt: "2026-11-25T08:00:00.000Z",
    updatedAt: "2026-11-25T08:00:00.000Z",
    ...overrides,
  };
}

function makeCounts(overrides: Partial<NewsCountsDto> = {}): NewsCountsDto {
  return {
    total: 2,
    queued: 0,
    processing: 0,
    ready: 2,
    partial: 0,
    failed: 0,
    draft: 0,
    unread: 0,
    saved: 2,
    savedArchived: 0,
    dismissed: 0,
    queue: 0,
    inbox: 0,
    done: 2,
    ...overrides,
  };
}

describe("ProcessNewsSheet (Flow 2+) & NewsCompactCard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    consumeRoadmapRefreshPending();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders NewsCompactCard with Lesson chip for linked items and tags for archive-only items", () => {
    const linked = makeSavedItem({
      id: "ar-1",
      archivedAt: "2026-11-28T10:00:00.000Z",
      compactSummary: "Tóm tắt nén gắn Lesson.",
      linkedLessons: [
        {
          lessonId: "l-1",
          lessonSlug: "hybrid-rag",
          roadmapSlug: "ai-arch",
          title: "Hybrid RAG",
        },
      ],
    });
    const refOnly = makeSavedItem({
      id: "ar-2",
      title: "UI Thumb Zone Reference",
      archivedAt: "2026-11-28T10:00:00.000Z",
      compactSummary: "Giữ nút 50/50 ở đáy màn mobile.",
      linkedLessons: [],
      tags: ["mobile", "ux"],
    });

    const onSelect = vi.fn();
    const onOpenExternal = vi.fn();
    render(
      <>
        <NewsCompactCard item={linked} onSelect={onSelect} onOpenExternal={onOpenExternal} />
        <NewsCompactCard item={refOnly} onSelect={onSelect} onOpenExternal={onOpenExternal} />
      </>
    );

    expect(screen.getByText("Tóm tắt nén gắn Lesson.")).toBeTruthy();
    const lessonLink = screen.getByRole("link", { name: /Lesson: Hybrid RAG/ });
    expect(lessonLink.getAttribute("href")).toBe("/ai-arch/hybrid-rag");

    expect(screen.getByText("#mobile")).toBeTruthy();
    expect(screen.getByText(/Tham khảo/)).toBeTruthy();

    const compactButtons = screen.getAllByRole("button");
    expect(compactButtons[0].className.split(/\s+/)).toContain("active:translate-none");

    // Clicking summary, tag, or card surface selects the card; clicking Lesson chip or external link does not
    fireEvent.click(screen.getByText("Tóm tắt nén gắn Lesson."));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith(linked);

    fireEvent.click(screen.getByText("#mobile"));
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).toHaveBeenLastCalledWith(refOnly);

    fireEvent.click(lessonLink);
    expect(onSelect).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getAllByLabelText("Mở nguồn gốc")[0]);
    expect(onOpenExternal).toHaveBeenCalledWith(linked);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it("opens Process tuần from Đã lưu, runs Abot group match, and commits batch synthesis to Lesson + Archive", async () => {
    const itemA = makeSavedItem({ id: "sv-1", title: "Contextual Retrieval" });
    const itemB = makeSavedItem({
      id: "sv-2",
      title: "Parent Chunk Folding",
      domain: "youtube.com",
      platform: "youtube",
      tldr: "Fold điểm chunk về Lesson cha.",
      takeaways: ["Lấy pool x3 rồi fold theo max score."],
    });

    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      media: "",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    vi.spyOn(newsService, "fetchNewsFeed").mockResolvedValue({
      items: [],
      counts: makeCounts({ saved: 0, savedArchived: 2 }),
      tags: [],
      duplicateTitles: {},
      hasMore: false,
    });
    const matchSpy = vi.spyOn(newsService, "matchNewsBatchLessons").mockResolvedValue({
      results: {
        "sv-1": {
          suggestedTopicSlug: "ai-arch",
          suggestedTopicTitle: "AI Architecture",
          suggestedSection: "Retrieval",
          matches: [
            {
              lessonId: "l-rel-1",
              lessonSlug: "bm25",
              title: "BM25 Search",
              topicSlug: "ai-arch",
              topicTitle: "AI Architecture",
              section: "Retrieval",
              score: 0.88,
              duplicateWarning: false,
              versionUpdateHint: false,
            },
          ],
        },
        "sv-2": {
          suggestedTopicSlug: "ai-arch",
          suggestedTopicTitle: "AI Architecture",
          suggestedSection: "Retrieval",
          matches: [],
        },
      },
      failedIds: [],
    });
    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({
      roadmaps: [
        { id: "t-1", slug: "ai-arch", title: "AI Architecture", order: 0, isLocked: false, _count: { items: 1 } },
      ],
    });
    vi.spyOn(roadmapService, "fetchRoadmapBySlug").mockResolvedValue({
      roadmap: { id: "t-1", slug: "ai-arch", title: "AI Architecture", order: 0, isLocked: false },
      items: [],
      sections: ["Retrieval"],
    });
    const draftSpy = vi.spyOn(newsService, "draftNewsLesson").mockResolvedValue({
      mode: "raw",
      reason: "unavailable",
      lessonContent: "",
      lessonUpdatedAt: null,
    });
    const processSpy = vi.spyOn(newsService, "processNewsBatch").mockResolvedValue({
      kind: "created",
      lesson: { id: "l-new", slug: "contextual-retrieval", roadmapSlug: "ai-arch" },
      provenanceCount: 2,
      archivedCount: 2,
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <ToastProvider>
          <NewsFeedClient
            initialData={{
              items: [itemA, itemB],
              counts: makeCounts(),
              tags: [],
              duplicateTitles: {},
              hasMore: false,
            }}
            initialParams={{ view: "saved", sort: "latest" }}
          />
        </ToastProvider>
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Process tuần" }));
    expect(await screen.findByRole("dialog", { name: "Process tuần" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cbot gợi ý nhóm" }));
    await waitFor(() => expect(matchSpy).toHaveBeenCalledWith(["sv-1", "sv-2"]));

    const clusterPick = await screen.findByRole("button", { name: "+ AI Architecture (2)" });
    fireEvent.click(clusterPick);

    fireEvent.click(screen.getByRole("button", { name: /Vào Lesson \(2\)/ }));
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());

    // Toggle relates Lesson chip and submit via Bước 3 Bản nháp
    fireEvent.click(await screen.findByRole("button", { name: "BM25 Search" }));
    fireEvent.click(screen.getByRole("button", { name: /Xem bản nháp/ }));
    await waitFor(() => expect(draftSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText("Bước 3/3")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Chốt → Lesson/ }));

    await waitFor(() => expect(processSpy).toHaveBeenCalledTimes(1));
    expect(processSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "create_lesson",
        roadmapSlug: "ai-arch",
        section: "Retrieval",
        relatedLessonIds: ["l-rel-1"],
      })
    );
    expect(consumeRoadmapRefreshPending()).toBe(true);
  });

  it("supports Archive-only flow for reference articles without touching Lessons", async () => {
    const item = makeSavedItem({ id: "sv-ref", title: "Apple Design Benchmark" });
    const archiveSpy = vi.spyOn(newsService, "archiveNewsItems").mockResolvedValue({
      archivedCount: 1,
    });
    const onClose = vi.fn();
    const onCompleted = vi.fn();

    render(
      <ProcessNewsSheet
        open={true}
        items={[item]}
        onClose={onClose}
        onDeleteItem={async () => {}}
        onCompleted={onCompleted}
      />
    );

    fireEvent.click(screen.getByLabelText("Chọn Apple Design Benchmark"));
    fireEvent.click(screen.getByRole("button", { name: /Lưu trữ \(1\)/ }));

    const summaryInput = screen.getByLabelText("Tóm tắt lưu trữ cho Apple Design Benchmark");
    fireEvent.change(summaryInput, { target: { value: "Tham khảo typography 90/9/1." } });
    fireEvent.click(screen.getByRole("button", { name: "Đẩy vào Lưu trữ" }));

    await waitFor(() =>
      expect(archiveSpy).toHaveBeenCalledWith([
        { newsItemId: "sv-ref", compactSummary: "Tham khảo typography 90/9/1." },
      ])
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCompleted).toHaveBeenCalledWith(
      expect.objectContaining({ archivedIds: ["sv-ref"], viewAfter: "savedArchived" })
    );
  });

  it("chunks matchNewsBatchLessons over 20 items cleanly and translates Validation failed issues to Vietnamese", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: { "id-1": { matches: [] } }, failedIds: [] }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: { "id-21": { matches: [] } }, failedIds: [] }), {
          status: 200,
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const ids = Array.from({ length: 25 }, (_, i) => `id-${i + 1}`);
    const result = await newsService.matchNewsBatchLessons(ids);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).newsItemIds).toHaveLength(20);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).newsItemIds).toHaveLength(5);
    expect(result.results["id-1"]).toBeDefined();
    expect(result.results["id-21"]).toBeDefined();

    // Validation failed payload from API is translated to clear Vietnamese instead of raw string
    const errFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "Validation failed",
          issues: [{ path: ["newsItemIds"], code: "too_big", maximum: 50 }],
        }),
        { status: 400 }
      )
    );
    vi.stubGlobal("fetch", errFetch);
    await expect(newsService.matchNewsBatchLessons(["a"])).rejects.toThrow(
      /Tối đa 50 bài mỗi lần đối chiếu Cbot/
    );
  });

  it("shows pinned dismissible validation feedback and highlights missing fields cleanly", async () => {
    const manyItems = Array.from({ length: 21 }, (_, idx) =>
      makeSavedItem({ id: `sv-${idx + 1}`, title: `Bài viết ${idx + 1}` })
    );
    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({ roadmaps: [] });

    render(
      <ProcessNewsSheet
        open={true}
        items={manyItems}
        onClose={vi.fn()}
        onDeleteItem={async () => {}}
        onCompleted={vi.fn()}
      />
    );

    // Selecting > 20 items warns and prevents broken Step 2 submission while keeping Lưu trữ available
    fireEvent.click(screen.getByRole("button", { name: "Chọn hết (21)" }));
    expect(screen.getByText(/Gom 1 Lesson tối đa 20 bài mỗi lượt/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /Vào Lesson \(21\)/ }) as HTMLButtonElement).disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: /Lưu trữ \(21\)/ }) as HTMLButtonElement).disabled
    ).toBe(false);

    // Unselect all, pick 1, go to Step 2 and click Chốt without Topic -> shows dismissible alert + aria-invalid
    fireEvent.click(screen.getByRole("button", { name: "Bỏ chọn hết" }));
    fireEvent.click(screen.getByLabelText("Chọn Bài viết 1"));
    fireEvent.click(screen.getByRole("button", { name: /Vào Lesson \(1\)/ }));
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Xem bản nháp/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Hãy chọn Topic đích trước khi chốt.");
    expect(screen.getByLabelText(/Topic/).getAttribute("aria-invalid")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Đóng thông báo lỗi" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("prioritizes matched Lesson/Topic articles first and auto-checks only the top existing Topic cluster", async () => {
    const unmatchedRef = makeSavedItem({ id: "sv-ref", title: "Random Note Without Topic" });
    const matchedTopicA = makeSavedItem({ id: "sv-topic-a", title: "Vector Indexing Deep Dive" });
    const matchedTopicB = makeSavedItem({ id: "sv-topic-b", title: "Hybrid Rerank Pipeline" });
    const matchedUpdate = makeSavedItem({ id: "sv-upd", title: "Next.js 16 Release Notes" });

    vi.spyOn(newsService, "matchNewsBatchLessons").mockResolvedValue({
      results: {
        "sv-ref": {
          suggestedTopicSlug: null,
          suggestedTopicTitle: null,
          suggestedSection: null,
          matches: [],
        },
        "sv-topic-a": {
          suggestedTopicSlug: "ai-arch",
          suggestedTopicTitle: "AI Architecture",
          suggestedSection: "Retrieval",
          matches: [],
        },
        "sv-topic-b": {
          suggestedTopicSlug: "ai-arch",
          suggestedTopicTitle: "AI Architecture",
          suggestedSection: "Retrieval",
          matches: [],
        },
        "sv-upd": {
          suggestedTopicSlug: "frontend",
          suggestedTopicTitle: "Frontend",
          suggestedSection: null,
          matches: [
            {
              lessonId: "l-next",
              lessonSlug: "nextjs",
              title: "Next.js Core",
              topicSlug: "frontend",
              topicTitle: "Frontend",
              section: null,
              score: 0.91,
              duplicateWarning: false,
              versionUpdateHint: true,
            },
          ],
        },
      },
      failedIds: [],
    });

    render(
      <ProcessNewsSheet
        open={true}
        items={[unmatchedRef, matchedTopicA, matchedTopicB, matchedUpdate]}
        onClose={vi.fn()}
        onDeleteItem={async () => {}}
        onCompleted={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Cbot gợi ý nhóm" }));
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: /Vào Lesson \(2\)/ }) as HTMLButtonElement).disabled
      ).toBe(false)
    );

    // Top existing Topic cluster (ai-arch: 2 items) is auto-checked without mixing frontend
    expect(
      (screen.getByLabelText("Chọn Vector Indexing Deep Dive") as HTMLInputElement).checked
    ).toBe(true);
    expect(
      (screen.getByLabelText("Chọn Hybrid Rerank Pipeline") as HTMLInputElement).checked
    ).toBe(true);
    expect((screen.getByLabelText("Chọn Next.js 16 Release Notes") as HTMLInputElement).checked).toBe(
      false
    );
    expect(
      (screen.getByLabelText("Chọn Random Note Without Topic") as HTMLInputElement).checked
    ).toBe(false);

    // Prioritized order: versionUpdateHint -> suggestedTopic -> Tham khảo lẻ
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.map((cb) => cb.getAttribute("aria-label"))).toEqual([
      "Chọn Next.js 16 Release Notes",
      "Chọn Vector Indexing Deep Dive",
      "Chọn Hybrid Rerank Pipeline",
      "Chọn Random Note Without Topic",
    ]);
  });

  it("displays New Group cluster pills without auto-checking them, and pre-fills inline New Topic when picked", async () => {
    const newTopicItem = makeSavedItem({ id: "sv-new", title: "Thumb Zone 50/50 Guidelines" });
    const unmatchedItem = makeSavedItem({ id: "sv-odd", title: "Random Link" });

    vi.spyOn(newsService, "matchNewsBatchLessons").mockResolvedValue({
      results: {
        "sv-new": {
          suggestedTopicSlug: null,
          suggestedTopicTitle: null,
          suggestedSection: null,
          matches: [],
          suggestedNewGroup: {
            kind: "new_topic",
            groupKey: "topic:mobile-ux",
            groupLabel: "Mobile UX",
            topicSlug: "mobile-ux",
            topicTitle: "Mobile UX",
            section: "Thumb Zone",
          },
        },
        "sv-odd": {
          suggestedTopicSlug: null,
          suggestedTopicTitle: null,
          suggestedSection: null,
          matches: [],
        },
      },
      failedIds: [],
    });
    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({ roadmaps: [] });
    vi.spyOn(newsService, "draftNewsLesson").mockResolvedValue({
      mode: "raw",
      reason: "unavailable",
      lessonContent: "",
      lessonUpdatedAt: null,
    });
    const processSpy = vi.spyOn(newsService, "processNewsBatch").mockResolvedValue({
      kind: "created",
      lesson: { id: "l-new", slug: "thumb-zone", roadmapSlug: "mobile-ux" },
      provenanceCount: 1,
      archivedCount: 1,
    });

    render(
      <ProcessNewsSheet
        open={true}
        items={[unmatchedItem, newTopicItem]}
        onClose={vi.fn()}
        onDeleteItem={async () => {}}
        onCompleted={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Cbot gợi ý nhóm" }));
    const newGroupPill = await screen.findByRole("button", { name: "+ Mới: Mobile UX (1)" });
    expect(screen.getByText(/Topic mới: Mobile UX/)).toBeTruthy();
    // New groups are not auto-checked; Owner explicitly clicks the pill
    expect(
      (screen.getByRole("button", { name: /Vào Lesson \(0\)/ }) as HTMLButtonElement).disabled
    ).toBe(true);

    fireEvent.click(newGroupPill);
    fireEvent.click(screen.getByRole("button", { name: /Vào Lesson \(1\)/ }));
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());

    const topicInput = screen.getByLabelText(/Topic/) as HTMLInputElement;
    expect(topicInput.value).toBe("Mobile UX");

    vi.spyOn(newsService, "draftNewsLesson").mockResolvedValue({
      mode: "raw",
      reason: "unavailable",
      lessonContent: "",
      lessonUpdatedAt: null,
    });
    fireEvent.click(screen.getByRole("button", { name: /Xem bản nháp/ }));
    await waitFor(() => expect(screen.getByText("Bước 3/3")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Chốt → Lesson/ }));
    await waitFor(() => expect(processSpy).toHaveBeenCalledTimes(1));
    expect(processSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "create_lesson",
        newTopicTitle: "Mobile UX",
        section: "Thumb Zone",
      })
    );
  });

  it("auto-unchecks overlapping statements across items, prefills append_to_lesson on version update, and offers reference-only archive pill", async () => {
    const itemA = makeSavedItem({
      id: "sv-upd",
      title: "[Hot] Next.js Caching v16.2",
      takeaways: [
        "**use cache** replaces unstable_cache in Next.js 16.2.",
        "Subscribe to our newsletter!",
      ],
    });
    const itemB = makeSavedItem({
      id: "sv-dup",
      title: "Next.js 16.2 Cache Deep Dive",
      takeaways: [
        "**use cache** replaces unstable_cache in Next.js 16.2 across dynamic Server Components.",
        "Cache Life profiles control stale-while-revalidate windows.",
      ],
    });
    const itemRef = makeSavedItem({
      id: "sv-ref",
      title: "Random Lifestyle Post",
      takeaways: ["Unrelated coffee notes."],
    });

    vi.spyOn(newsService, "matchNewsBatchLessons").mockResolvedValue({
      results: {
        "sv-upd": {
          suggestedTopicSlug: "frontend",
          suggestedTopicTitle: "Frontend",
          suggestedSection: "Next.js",
          recommendedAction: "append_update",
          confidence: 0.92,
          matches: [
            {
              lessonId: "l-next",
              lessonSlug: "nextjs-caching",
              title: "Next.js Caching",
              topicSlug: "frontend",
              topicTitle: "Frontend",
              section: "Next.js",
              score: 0.92,
              duplicateWarning: false,
              versionUpdateHint: true,
            },
          ],
        },
        "sv-dup": {
          suggestedTopicSlug: "frontend",
          suggestedTopicTitle: "Frontend",
          suggestedSection: "Next.js",
          confidence: 0.85,
          matches: [],
        },
        "sv-ref": {
          suggestedTopicSlug: null,
          suggestedTopicTitle: null,
          suggestedSection: null,
          recommendedAction: "archive_reference",
          matches: [],
        },
      },
      failedIds: [],
    });
    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({
      roadmaps: [{ id: "t-fe", slug: "frontend", title: "Frontend", order: 0, isLocked: false, _count: { items: 1 } }],
    });
    vi.spyOn(roadmapService, "fetchRoadmapBySlug").mockResolvedValue({
      roadmap: { id: "t-fe", slug: "frontend", title: "Frontend", order: 0, isLocked: false },
      items: [
        {
          id: "l-next",
          slug: "nextjs-caching",
          title: "Next.js Caching",
          section: "Next.js",
          order: 0,
          description: "",
          createdAt: "2026-11-25T08:00:00.000Z",
          updatedAt: "2026-11-25T08:00:00.000Z",
        },
      ],
      sections: ["Next.js"],
    });

    render(
      <ProcessNewsSheet
        open={true}
        items={[itemA, itemB, itemRef]}
        onClose={vi.fn()}
        onDeleteItem={async () => {}}
        onCompleted={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Cbot gợi ý nhóm" }));
    const refPill = await screen.findByRole("button", { name: "+ Tham khảo / Ngoài K-Hub (1)" });
    expect(refPill).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "+ Frontend (2)" }));
    fireEvent.click(screen.getByRole("button", { name: /Vào Lesson \(2\)/ }));
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());

    expect(screen.getByText(/Đã tự bỏ chọn 2 ý trùng \/ ít giá trị/)).toBeTruthy();
    expect(screen.getByText(/Trùng ý · Next\.js 16\.2 Cache Deep Dive/)).toBeTruthy();
    expect(screen.getByText(/Nhiễu \/ ít giá trị/)).toBeTruthy();
    expect(
      (screen.getByRole("radio", { name: "Nối Lesson cũ" }) as HTMLInputElement).getAttribute("aria-checked")
    ).toBe("true");
    await waitFor(() =>
      expect((screen.getByLabelText(/Lesson đích/) as HTMLSelectElement).value).toBe("l-next")
    );
  });

  it("opens straight on step 2 for the reader long-press shortcut and goes back to step 1 with that item checked", async () => {
    const item = makeSavedItem({ id: "sv-short-1", title: "Shortcut Article" });
    const other = makeSavedItem({ id: "sv-short-2", title: "Other Article" });
    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({ roadmaps: [] });
    const props = {
      items: [item, other],
      onClose: vi.fn(),
      onDeleteItem: async () => {},
      onCompleted: vi.fn(),
    };

    const { rerender } = render(<ProcessNewsSheet open={false} {...props} />);
    rerender(
      <ProcessNewsSheet open={true} initialItemIds={["sv-short-1"]} initialStep="synthesize" {...props} />
    );

    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());
    expect(screen.queryByText("Bước 1/3")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Quay lại" }));
    await waitFor(() => expect(screen.getByText("Bước 1/3")).toBeTruthy());
    expect((screen.getByLabelText("Chọn Shortcut Article") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Chọn Other Article") as HTMLInputElement).checked).toBe(false);
  });

  it("stays on step 1 when the shortcut item is not ready", async () => {
    const item = makeSavedItem({ id: "sv-short-3", title: "Processing Article", ingestStatus: "processing" });
    const props = { items: [item], onClose: vi.fn(), onDeleteItem: async () => {}, onCompleted: vi.fn() };

    const { rerender } = render(<ProcessNewsSheet open={false} {...props} />);
    rerender(
      <ProcessNewsSheet open={true} initialItemIds={["sv-short-3"]} initialStep="synthesize" {...props} />
    );

    await waitFor(() => expect(screen.getByText("Bước 1/3")).toBeTruthy());
    expect(screen.queryByText("Bước 2/3")).toBeNull();
  });

  it("calls draftNewsLesson with S1..Sn, supports Quay lại, and submits draft + draftMeta on Chốt", async () => {
    const item = makeSavedItem({
      id: "sv-draft-1",
      title: "Agentic RAG",
      takeaways: ["Ý thứ nhất.", "Ý thứ hai."],
    });
    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({
      roadmaps: [{ id: "t-1", slug: "ai-arch", title: "AI Architecture", order: 0, isLocked: false, _count: { items: 1 } }],
    });
    vi.spyOn(roadmapService, "fetchRoadmapBySlug").mockResolvedValue({
      roadmap: { id: "t-1", slug: "ai-arch", title: "AI Architecture", order: 0, isLocked: false },
      items: [
        {
          id: "l-1",
          slug: "rag",
          title: "RAG Core",
          section: "Retrieval",
          order: 0,
          description: "",
          createdAt: "2026-11-25T08:00:00.000Z",
          updatedAt: "2026-11-25T08:00:00.000Z",
        },
      ],
      sections: ["Retrieval"],
    });
    const draftSpy = vi.spyOn(newsService, "draftNewsLesson").mockResolvedValue({
      mode: "draft",
      lessonContent: "<h2>Tổng quan</h2><p>Cũ.</p>",
      lessonUpdatedAt: "2026-11-25T08:00:00.000Z",
      draft: {
        sections: [
          {
            placement: "existing_h2",
            heading: "Tổng quan",
            blocks: [{ text: "Đoạn đã gộp.", statementIds: ["S1", "S2"] }],
          },
        ],
        skipped: [],
        traceId: "trace-ui-1",
      },
    });
    const processSpy = vi.spyOn(newsService, "processNewsBatch").mockResolvedValue({
      kind: "created",
      lesson: { id: "l-1", slug: "rag", roadmapSlug: "ai-arch" },
      provenanceCount: 2,
      archivedCount: 1,
    });

    render(
      <ProcessNewsSheet
        open={true}
        items={[item]}
        onClose={vi.fn()}
        onDeleteItem={async () => {}}
        onCompleted={vi.fn()}
      />
    );

    fireEvent.click(screen.getByLabelText("Chọn Agentic RAG"));
    fireEvent.click(screen.getByRole("button", { name: /Vào Lesson \(1\)/ }));
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "AI Architecture" })).toBeTruthy()
    );
    fireEvent.change(screen.getByLabelText(/Topic/), { target: { value: "ai-arch" } });

    fireEvent.click(screen.getByRole("radio", { name: "Nối Lesson cũ" }));
    await waitFor(() =>
      expect(screen.getByRole("option", { name: /RAG Core/ })).toBeTruthy()
    );
    fireEvent.change(screen.getByLabelText(/Lesson đích/), { target: { value: "l-1" } });
    expect((screen.getByLabelText(/Lesson đích/) as HTMLSelectElement).value).toBe("l-1");

    fireEvent.click(screen.getByRole("button", { name: /Xem bản nháp/ }));
    await waitFor(() => expect(draftSpy).toHaveBeenCalledTimes(1));
    expect(draftSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "append_to_lesson",
        lessonId: "l-1",
        statements: [
          expect.objectContaining({ id: "S1", newsItemId: "sv-draft-1" }),
        ],
      })
    );

    expect(await screen.findByText("Đoạn đã gộp.")).toBeTruthy();

    // Quay lại preserves Step 2 selections
    fireEvent.click(screen.getByRole("button", { name: "Quay lại" }));
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());
    expect((screen.getByLabelText(/Lesson đích/) as HTMLSelectElement).value).toBe("l-1");

    // Forward again and Chốt
    fireEvent.click(screen.getByRole("button", { name: /Xem bản nháp/ }));
    expect(await screen.findByText("Đoạn đã gộp.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Chốt → Lesson/ }));

    await waitFor(() => expect(processSpy).toHaveBeenCalledTimes(1));
    expect(processSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "append_to_lesson",
        lessonId: "l-1",
        draft: {
          sections: [
            expect.objectContaining({
              placement: "existing_h2",
              heading: "Tổng quan",
            }),
          ],
        },
        draftMeta: {
          traceId: "trace-ui-1",
          totalBlocks: 1,
          editedBlocks: 0,
          removedBlocks: 0,
          restoredSkipped: 0,
        },
      })
    );
  });

  it("allows switching to raw mode during loading and submits without draft", async () => {
    const item = makeSavedItem({ id: "sv-raw-1", title: "Slow Draft Item" });
    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({
      roadmaps: [{ id: "t-1", slug: "ai-arch", title: "AI Architecture", order: 0, isLocked: false, _count: { items: 1 } }],
    });
    vi.spyOn(roadmapService, "fetchRoadmapBySlug").mockResolvedValue({
      roadmap: { id: "t-1", slug: "ai-arch", title: "AI Architecture", order: 0, isLocked: false },
      items: [],
      sections: [],
    });
    vi.spyOn(newsService, "draftNewsLesson").mockImplementation(
      () => new Promise(() => {})
    );
    const processSpy = vi.spyOn(newsService, "processNewsBatch").mockResolvedValue({
      kind: "created",
      lesson: { id: "l-new", slug: "slow-draft-item", roadmapSlug: "ai-arch" },
      provenanceCount: 1,
      archivedCount: 1,
    });

    render(
      <ProcessNewsSheet
        open={true}
        items={[item]}
        onClose={vi.fn()}
        onDeleteItem={async () => {}}
        onCompleted={vi.fn()}
      />
    );

    fireEvent.click(screen.getByLabelText("Chọn Slow Draft Item"));
    fireEvent.click(screen.getByRole("button", { name: /Vào Lesson \(1\)/ }));
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "AI Architecture" })).toBeTruthy()
    );
    fireEvent.change(screen.getByLabelText(/Topic/), { target: { value: "ai-arch" } });

    fireEvent.click(screen.getByRole("button", { name: /Xem bản nháp/ }));
    const rawBtn = await screen.findByRole("button", { name: "Dùng bản thô" });
    fireEvent.click(rawBtn);

    fireEvent.click(screen.getByRole("button", { name: /Chốt → Lesson/ }));
    await waitFor(() => expect(processSpy).toHaveBeenCalledTimes(1));
    expect(processSpy.mock.calls[0][0]).not.toHaveProperty("draft");
  });

  it("shows cluster cards with 1-click actions, mixed-topic warning, read-only personalNote (never sent to Abot), and contradicts relation toggle", async () => {
    const aiItem = makeSavedItem({
      id: "sv-c-1",
      title: "RAG Chunking Study",
      personalNote: "GHI_CHU_MAT_RIENG_CUA_OWNER",
      summaryMeta: {
        whyItMatters: "Tăng độ chính xác retrieval.",
        caveats: ["Giới hạn chunk 512 token."],
        codeOrCommands: [],
        signalLevel: "high",
      },
    });
    const feItem = makeSavedItem({ id: "sv-c-2", title: "CSS Anchor Positioning" });
    const refItem = makeSavedItem({ id: "sv-c-3", title: "Random Coffee Notes" });

    vi.spyOn(newsService, "matchNewsBatchLessons").mockResolvedValue({
      results: {
        "sv-c-1": {
          suggestedTopicSlug: "ai-arch",
          suggestedTopicTitle: "AI Architecture",
          suggestedSection: "RAG",
          matches: [
            {
              lessonId: "l-contra",
              lessonSlug: "fixed-chunking",
              title: "Fixed Size Chunking",
              topicSlug: "ai-arch",
              topicTitle: "AI Architecture",
              section: "RAG",
              score: 0.85,
              duplicateWarning: false,
              versionUpdateHint: false,
              contradictionWarning: true,
            },
          ],
        },
        "sv-c-2": {
          suggestedTopicSlug: "frontend",
          suggestedTopicTitle: "Frontend",
          suggestedSection: "CSS",
          matches: [],
        },
        "sv-c-3": {
          suggestedTopicSlug: null,
          suggestedTopicTitle: null,
          suggestedSection: null,
          matches: [],
        },
      },
      failedIds: [],
    });
    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({
      roadmaps: [{ id: "t-1", slug: "ai-arch", title: "AI Architecture", order: 0, isLocked: false, _count: { items: 1 } }],
    });
    vi.spyOn(roadmapService, "fetchRoadmapBySlug").mockResolvedValue({
      roadmap: { id: "t-1", slug: "ai-arch", title: "AI Architecture", order: 0, isLocked: false },
      items: [],
      sections: ["RAG"],
    });
    const draftSpy = vi.spyOn(newsService, "draftNewsLesson").mockResolvedValue({
      mode: "raw",
      reason: "unavailable",
      lessonContent: "",
      lessonUpdatedAt: null,
    });
    const processSpy = vi.spyOn(newsService, "processNewsBatch").mockResolvedValue({
      kind: "created",
      lesson: { id: "l-new", slug: "rag-chunking", roadmapSlug: "ai-arch" },
      provenanceCount: 2,
      archivedCount: 1,
    });

    render(
      <ProcessNewsSheet
        open={true}
        items={[aiItem, feItem, refItem]}
        onClose={vi.fn()}
        onDeleteItem={async () => {}}
        onCompleted={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Cbot gợi ý nhóm" }));
    expect(await screen.findByRole("button", { name: /Lưu trữ tất cả \(1\)/ })).toBeTruthy();

    // Selecting across two Topics warns the Owner ("RAG Chunking Study" is already auto-checked)
    expect((screen.getByLabelText("Chọn RAG Chunking Study") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText("Chọn CSS Anchor Positioning"));
    expect(screen.getByText(/Đang chọn trộn nhiều Topic/)).toBeTruthy();

    // 1-click Xử lý cụm này jumps to Bước 2 with the cluster's ready items
    const processClusterBtns = screen.getAllByRole("button", { name: /Xử lý cụm này/ });
    fireEvent.click(processClusterBtns[0]);
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());

    // personalNote is displayed read-only to Owner, caveats included in statements, and contradicts candidate auto-selected as contradicts
    expect(screen.getByText(/GHI_CHU_MAT_RIENG_CUA_OWNER/)).toBeTruthy();
    expect(screen.getByText("Lưu ý / Hạn chế")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Fixed Size Chunking.*Trái chiều\?/ }));
    expect(screen.getByRole("button", { name: "Đổi loại liên kết cho Fixed Size Chunking" }).textContent).toBe("Trái chiều");

    fireEvent.click(screen.getByRole("button", { name: /Xem bản nháp/ }));
    await waitFor(() => expect(draftSpy).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(draftSpy.mock.calls[0][0])).not.toContain("GHI_CHU_MAT_RIENG_CUA_OWNER");

    fireEvent.click(screen.getByRole("button", { name: /Chốt → Lesson/ }));
    await waitFor(() => expect(processSpy).toHaveBeenCalledTimes(1));
    const submittedPayload = processSpy.mock.calls[0][0];
    expect(submittedPayload.relatedLessons).toEqual([{ lessonId: "l-contra", type: "contradicts" }]);
    expect(JSON.stringify(submittedPayload)).not.toContain("GHI_CHU_MAT_RIENG_CUA_OWNER");
  });

  it("archives zero-statement duplicate items in a cluster cleanly without creating provenance and refreshes stale matches for remaining items", async () => {
    const itemMain = makeSavedItem({
      id: "sv-z-1",
      title: "Contextual Retrieval Primary",
      takeaways: [
        "Contextual embeddings với BM25 hybrid giảm 49% lỗi retrieval chunk trên tập tài liệu lớn",
      ],
    });
    const itemDup = makeSavedItem({
      id: "sv-z-2",
      title: "Contextual Retrieval Duplicate",
      takeaways: [
        "Contextual embeddings với BM25 hybrid giảm 49% lỗi retrieval chunk",
      ],
    });
    const itemOther = makeSavedItem({
      id: "sv-z-3",
      title: "MCP Streamable Transport",
      takeaways: ["Streamable HTTP hỗ trợ kết nối hai chiều."],
    });

    const matchSpy = vi
      .spyOn(newsService, "matchNewsBatchLessons")
      .mockResolvedValue({
        results: {
          "sv-z-1": {
            suggestedTopicSlug: "ai",
            suggestedTopicTitle: "AI",
            suggestedSection: "RAG",
            confidence: 0.9,
            recommendedAction: "create_in_section",
            matches: [],
          },
          "sv-z-2": {
            suggestedTopicSlug: "ai",
            suggestedTopicTitle: "AI",
            suggestedSection: "RAG",
            confidence: 0.88,
            recommendedAction: "create_in_section",
            matches: [],
          },
          "sv-z-3": {
            suggestedTopicSlug: "mcp",
            suggestedTopicTitle: "MCP",
            suggestedSection: "Core",
            confidence: 0.85,
            recommendedAction: "create_in_section",
            matches: [],
          },
        },
        failedIds: [],
      });

    vi.spyOn(roadmapService, "fetchAllRoadmaps").mockResolvedValue({
      roadmaps: [{ id: "rm-1", title: "AI", slug: "ai", description: null, order: 0, _count: { items: 1 } }],
    });
    vi.spyOn(roadmapService, "fetchRoadmapBySlug").mockResolvedValue({
      roadmap: { id: "rm-1", title: "AI", slug: "ai", description: null },
      items: [],
      sections: ["RAG"],
    } as never);
    vi.spyOn(newsService, "draftNewsLesson").mockResolvedValue({
      mode: "raw",
      reason: "unavailable",
      lessonContent: "",
      lessonUpdatedAt: null,
    });
    const processSpy = vi.spyOn(newsService, "processNewsBatch").mockResolvedValue({
      kind: "created",
      lesson: { id: "l-new", slug: "ctx", roadmapSlug: "ai" },
      provenanceCount: 1,
      archivedCount: 1,
    });
    const archiveSpy = vi.spyOn(newsService, "archiveNewsItems").mockResolvedValue({
      archivedCount: 1,
    });
    const onCompleted = vi.fn();

    function ControlledSheetWrapper() {
      const [sheetItems, setSheetItems] = React.useState([itemMain, itemDup, itemOther]);
      return (
        <ProcessNewsSheet
          open
          items={sheetItems}
          onClose={vi.fn()}
          onDeleteItem={vi.fn()}
          onCompleted={(payload) => {
            onCompleted(payload);
            const archivedSet = new Set(payload.archivedIds);
            setSheetItems((prev) =>
              prev.map((it) =>
                archivedSet.has(it.id) ? { ...it, archivedAt: "2026-12-04T00:00:00.000Z" } : it
              )
            );
          }}
        />
      );
    }

    render(<ControlledSheetWrapper />);

    fireEvent.click(screen.getByRole("button", { name: "Cbot gợi ý nhóm" }));
    await waitFor(() => expect(matchSpy).toHaveBeenCalledTimes(1));

    const processClusterBtns = screen.getAllByRole("button", { name: /Xử lý cụm này/ });
    fireEvent.click(processClusterBtns[0]);
    await waitFor(() => expect(screen.getByText("Bước 2/3")).toBeTruthy());

    expect(screen.getByText("0 ý được chọn")).toBeTruthy();
    expect(screen.getByText(/Có 1 bài không còn ý nào được chọn/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Xem bản nháp/ }));
    await waitFor(() => expect(screen.getByText("Bước 3/3")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Chốt → Lesson/ }));
    await waitFor(() => expect(processSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(archiveSpy).toHaveBeenCalledTimes(1));

    expect(processSpy.mock.calls[0][0].sources.map((s) => s.newsItemId)).toEqual(["sv-z-1"]);
    expect(archiveSpy.mock.calls[0][0]).toEqual([
      expect.objectContaining({ newsItemId: "sv-z-2" }),
    ]);
    expect(onCompleted).toHaveBeenCalledWith(
      expect.objectContaining({
        archivedIds: ["sv-z-1", "sv-z-2"],
      })
    );

    // Returning to Bước 1 with remaining item shows stale notice and refreshes all remaining IDs on suggest
    await waitFor(() =>
      expect(screen.getByText(/K-Hub vừa cập nhật Lesson mới/)).toBeTruthy()
    );
    fireEvent.click(screen.getByRole("button", { name: "Cbot gợi ý nhóm" }));
    await waitFor(() => expect(matchSpy).toHaveBeenCalledTimes(2));
    expect(matchSpy.mock.calls[1][0]).toEqual(["sv-z-3"]);
  });
});
