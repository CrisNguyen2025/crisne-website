// @vitest-environment jsdom
import React, { useRef } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { practiceFixtures } from "../fixtures/digest-practice";
import { expectNoA11yViolations } from "../setup/a11y";

const routerMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

const actionsMock = vi.hoisted(() => ({
  loadDigestOverviewAction: vi.fn(),
  reconcileDigestSessionAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
}));

vi.mock("@/app/digest/actions", () => actionsMock);

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
    transitionTypes?: string[];
  }) => {
    const props = { ...rest };
    delete props.prefetch;
    delete props.transitionTypes;
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  },
}));

import { DigestWorkspace } from "@/components/digest/DigestWorkspace";
import {
  clearDigestSession,
  saveDigestSession,
} from "@/hooks/use-digest-session-storage";
import {
  evaluateSwipeLock,
  evaluateSwipeRelease,
  useDigestSwipe,
  type DigestSwipeDirection,
} from "@/hooks/use-digest-swipe";
import { formatLocalDateKey } from "@/lib/roadmap/digest-order";
import type {
  DigestOverview,
  DigestReviewItem,
} from "@/lib/roadmap/digest-types";

function makeCard(
  id: string,
  overrides: Partial<DigestReviewItem> = {}
): DigestReviewItem {
  return {
    id,
    slug: `slug-${id}`,
    title: `Lesson ${id}`,
    section: "Core",
    roadmapSlug: "ai",
    roadmapTitle: "AI Engineering",
    bucket: "due",
    nextReviewAt: "2026-12-14T10:00:00Z",
    statusUpdatedAt: null,
    version: `v-${id}`,
    prompt: {
      kind: "heading",
      promptTopic: `Khái niệm ${id}`,
      excerptParagraphs: [
        `Giải thích chi tiết cho ${id} dài hơn hai mươi ký tự.`,
      ],
      anchor: `khai-niem-${id}`,
      truncated: false,
    },
    ...overrides,
  };
}

function makeReadyOverview(
  overrides: Partial<Extract<DigestOverview, { kind: "ready" }>> = {}
): Extract<DigestOverview, { kind: "ready" }> {
  return {
    kind: "ready",
    topics: [
      { id: "t-ai", slug: "ai", title: "AI Engineering" },
      { id: "t-be", slug: "backend", title: "Backend" },
    ],
    activeTopic: null,
    nowIso: "2026-12-16T10:00:00Z",
    dueCount: 2,
    unscheduledCount: 4,
    reviewableTotal: 6,
    totalLessonsInScope: 8,
    reviewItems: [
      makeCard("1", { title: "Vector Embeddings", slug: "vector-embeddings" }),
      makeCard("2", {
        title: "Hybrid Search",
        slug: "hybrid-search",
        bucket: "due",
      }),
      makeCard("3", {
        title: "Reranking",
        slug: "reranking",
        bucket: "unscheduled",
        nextReviewAt: null,
      }),
      makeCard("4", {
        title: "Duplicate Name",
        slug: "duplicate-name-backend",
        roadmapSlug: "backend",
        roadmapTitle: "Backend",
        bucket: "unscheduled",
        nextReviewAt: null,
      }),
    ],
    nextUpcoming: null,
    learningItems: [
      {
        id: "l-tracing",
        slug: "tracing",
        title: "Tracing",
        roadmapSlug: "ai",
        roadmapTitle: "AI Engineering",
        activeSince: "2026-11-30T10:00:00Z",
        isStale: true,
      },
    ],
    suggestedTarget: null,
    ...overrides,
  };
}

function dispatchPointer(
  target: EventTarget,
  type:
    | "pointerdown"
    | "pointermove"
    | "pointerup"
    | "pointercancel"
    | "lostpointercapture",
  opts: {
    clientX: number;
    clientY: number;
    pointerId?: number;
    pointerType?: string;
  }
) {
  const Base = typeof PointerEvent !== "undefined" ? PointerEvent : MouseEvent;
  const ev = new Base(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX,
    clientY: opts.clientY,
  });
  Object.defineProperty(ev, "pointerId", { value: opts.pointerId ?? 1 });
  Object.defineProperty(ev, "pointerType", {
    value: opts.pointerType ?? "touch",
  });
  target.dispatchEvent(ev);
}

function SwipeHarness({
  enabled = true,
  onSwipe,
}: {
  enabled?: boolean;
  onSwipe: (dir: DigestSwipeDirection) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useDigestSwipe({ stageRef, contentRef, enabled, onSwipe });

  return (
    <div ref={stageRef} data-testid="swipe-stage">
      <div ref={contentRef} data-testid="swipe-content">
        <p>Đoạn văn bản ôn nhẩm</p>
        <button type="button" data-testid="inside-button">
          Nút bên trong
        </button>
        <pre data-testid="inside-pre">const x = 1;</pre>
      </div>
    </div>
  );
}

describe("DigestWorkspace UI, flows, resume, and accessibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actionsMock.loadDigestOverviewAction.mockReset();
    actionsMock.reconcileDigestSessionAction.mockReset();
    clearDigestSession();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearDigestSession();
    window.sessionStorage.clear();
  });

  function practiceView() {
    const items = practiceFixtures.map((fixture, i) =>
      makeCard(fixture.id, {
        title: fixture.title,
        practice: { revision: 1, question: fixture.questions[i] },
      })
    );
    const renderView = () =>
      render(
        <DigestWorkspace
          ownerKey="owner"
          initialOverview={makeReadyOverview({ reviewItems: items })}
          initialError={null}
        />
      );
    const view = renderView();
    fireEvent.click(screen.getByTestId("digest-start-btn"));
    return { view, renderView, items };
  }

  it("grades the first answer only and distinguishes a reveal from a scored response", async () => {
    const { view } = practiceView();
    const tap = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.queryByText("Tìm kiếm")).toBeNull();
    await expectNoA11yViolations(view.container);
    tap("Đúng");
    expect(screen.getByText(/Bạn chọn/)).toBeTruthy();
    tap("Luyện lại");
    tap("Sai");
    tap("Bài tiếp");
    tap("Xem lời giải");
    tap("Bài tiếp");
    tap("40%");
    tap("Hoàn tất lượt");
    expect(screen.getByTestId("digest-summary-line").textContent).toContain(
      "Đúng 1/2 câu đã trả lời · Xem lời giải 1"
    );
    expect(
      window.sessionStorage.getItem("cgent:digest:session:v1")
    ).not.toContain("correctOptionId");
  });

  it("resumes a choice without storing any question text and drops a revised question", async () => {
    const { view, renderView, items } = practiceView();
    fireEvent.click(screen.getByRole("button", { name: "Sai" }));
    const stored = window.sessionStorage.getItem("cgent:digest:session:v1");
    expect(stored).not.toContain("Reranking");
    expect(JSON.parse(stored ?? "{}").v).toBe(2);
    view.unmount();
    const skipped = { deleted: 0, reviewed: 0, noPrompt: 0, movedOrInvalid: 0 };
    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner",
      items,
      skipped,
    });
    const resumed = renderView();
    await screen.findByText("Lời giải");
    fireEvent.click(screen.getByRole("button", { name: "Luyện lại" }));
    fireEvent.click(screen.getByRole("button", { name: "Đúng" }));
    const retried = JSON.parse(
      window.sessionStorage.getItem("cgent:digest:session:v1") ?? "{}"
    );
    expect(retried.practice[items[0].id].first).toBe("false");
    resumed.unmount();
    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner",
      items: items.map((item) => ({ ...item, practice: undefined })),
      skipped,
    });
    renderView();
    await screen.findByText(/Câu hỏi đã thay đổi/);
    expect(screen.queryByText("Lời giải")).toBeNull();
    expect(screen.getByTestId("digest-primary-btn")).toBeTruthy();
  });

  function finishCards(count: number) {
    for (let i = 0; i < count; i++) {
      fireEvent.click(screen.getByTestId("digest-primary-btn"));
      fireEvent.click(screen.getByTestId("digest-primary-btn"));
    }
  }

  function renderQueue(ids: string[]) {
    const overview = makeReadyOverview({
      reviewItems: ids.map((id) => makeCard(id)),
      dueCount: ids.length,
      unscheduledCount: 0,
      reviewableTotal: ids.length,
    });
    const view = render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={overview}
        initialError={null}
      />
    );
    fireEvent.click(screen.getByTestId("digest-start-btn"));
    return { view, overview };
  }

  it("ends after two distinct batches, including after a reload", async () => {
    const { view, overview } = renderQueue(["1", "2", "3", "4", "5", "6"]);
    finishCards(3);
    expect(screen.getByText("Còn 3 bài khác")).toBeTruthy();
    fireEvent.click(screen.getByTestId("digest-next-batch-btn"));
    expect(screen.getByText("Lesson 4")).toBeTruthy();
    view.unmount();
    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      items: overview.reviewItems.slice(3),
      skipped: { deleted: 0, reviewed: 0, noPrompt: 0, movedOrInvalid: 0 },
    });
    render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={overview}
        initialError={null}
      />
    );
    await screen.findByText("Bài 1/3");
    finishCards(3);
    expect(screen.queryByTestId("digest-next-batch-btn")).toBeNull();
    expect(screen.queryByText(/Còn .* bài khác/)).toBeNull();
  });

  it.each([
    { finished: 1, undoTestId: "digest-undo-btn", restored: "Bài 1/3" },
    { finished: 3, undoTestId: "digest-summary-undo-btn", restored: "Bài 3/3" },
  ])(
    "keeps Undo when returning to the app with an unchanged queue ($undoTestId)",
    async ({ finished, undoTestId, restored }) => {
      const { overview } = renderQueue(["1", "2", "3"]);
      finishCards(finished);
      actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
        ok: true,
        ownerKey: "owner-1",
        items: overview.reviewItems,
        skipped: { deleted: 0, reviewed: 0, noPrompt: 0, movedOrInvalid: 0 },
      });
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(actionsMock.reconcileDigestSessionAction).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId(undoTestId));
      expect(screen.getByText(restored)).toBeTruthy();
    }
  );

  it("drops Undo when returning to the app with a lesson removed", async () => {
    const { overview } = renderQueue(["1", "2", "3"]);
    finishCards(1);
    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      items: overview.reviewItems.slice(1),
      skipped: { deleted: 1, reviewed: 0, noPrompt: 0, movedOrInvalid: 0 },
    });
    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: { ...overview, reviewItems: overview.reviewItems.slice(1) },
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByText("Bài 1/2")).toBeTruthy();
    expect(screen.queryByTestId("digest-undo-btn")).toBeNull();
  });

  it("does not recycle viewed lessons after retrying deferred cards", () => {
    renderQueue(["1", "2", "3"]);
    finishCards(2);
    fireEvent.click(screen.getByTestId("digest-defer-btn"));
    fireEvent.click(screen.getByTestId("digest-review-deferred-btn"));
    finishCards(1);
    expect(screen.queryByTestId("digest-next-batch-btn")).toBeNull();
  });

  it.each([0, 1])(
    "removes invalidated cards from Today and future batches, keeping %i",
    async (kept) => {
      const { overview } = renderQueue(["1", "2"]);
      const items = overview.reviewItems.slice(0, kept);
      actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
        ok: true,
        ownerKey: "owner-1",
        items,
        skipped: {
          deleted: kept ? 0 : 2,
          reviewed: kept,
          noPrompt: 0,
          movedOrInvalid: 0,
        },
      });
      actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
        ok: true,
        ownerKey: "owner-1",
        overview: {
          ...overview,
          reviewItems: items,
          dueCount: kept,
          reviewableTotal: kept,
        },
      });
      await act(async () => {
        window.dispatchEvent(new Event("roadmap:updated"));
      });
      if (kept) {
        finishCards(1);
        expect(screen.queryByTestId("digest-next-batch-btn")).toBeNull();
      } else {
        expect(screen.getByText("Hôm nay")).toBeTruthy();
        expect(screen.queryByTestId("digest-start-btn")).toBeNull();
      }
      expect(screen.queryByText("Lesson 2")).toBeNull();
    }
  );

  it("excludes the previous page when fetching more and skips items without a prompt", async () => {
    const overview = makeReadyOverview({
      reviewItems: [makeCard("1"), makeCard("2", { prompt: null })],
      hasMoreCandidates: true,
    });
    render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={overview}
        initialError={null}
      />
    );
    fireEvent.click(screen.getByTestId("digest-start-btn"));
    finishCards(1);
    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: makeReadyOverview({
        reviewItems: [makeCard("2", { prompt: null }), makeCard("3")],
        hasMoreCandidates: false,
      }),
    });
    fireEvent.click(screen.getByTestId("digest-next-batch-btn"));
    await screen.findByText("Lesson 3");
    expect(actionsMock.loadDigestOverviewAction).toHaveBeenCalledWith({
      excludeIds: ["1", "2"],
      topicSlug: undefined,
    });
    finishCards(1);
    expect(screen.queryByTestId("digest-next-batch-btn")).toBeNull();
  });

  it("moves past an entire page without prompts before starting recall", async () => {
    const overview = makeReadyOverview({
      reviewItems: [makeCard("1", { prompt: null })],
      hasMoreCandidates: true,
    });
    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: makeReadyOverview({ reviewItems: [makeCard("2")] }),
    });
    render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={overview}
        initialError={null}
      />
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Tìm bài có đoạn trích" })
      );
    });
    await screen.findByText("Bài 1/1");
    expect(screen.getByText("Lesson 2")).toBeTruthy();
    expect(actionsMock.loadDigestOverviewAction).toHaveBeenCalledWith({
      excludeIds: ["1"],
      topicSlug: undefined,
    });
  });

  it("blocks stale starts when the refresh after deletion fails", async () => {
    renderQueue(["1"]);
    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      items: [],
      skipped: { deleted: 1, reviewed: 0, noPrompt: 0, movedOrInvalid: 0 },
    });
    actionsMock.loadDigestOverviewAction.mockRejectedValueOnce(
      new Error("offline")
    );
    await act(async () => {
      window.dispatchEvent(new Event("roadmap:updated"));
    });
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeTruthy();
    expect(screen.queryByTestId("digest-start-btn")).toBeNull();
    expect(screen.queryByText("Lesson 1")).toBeNull();
  });

  it("hides an active question when verification fails and resumes after retry", async () => {
    const { items } = practiceView();
    actionsMock.reconcileDigestSessionAction.mockRejectedValueOnce(
      new Error("offline")
    );
    await act(async () => {
      window.dispatchEvent(new Event("roadmap:updated"));
    });
    expect(screen.queryByRole("button", { name: "Sai" })).toBeNull();
    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner",
      items,
      skipped: { deleted: 0, reviewed: 0, noPrompt: 0, movedOrInvalid: 0 },
    });
    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner",
      overview: makeReadyOverview({ reviewItems: items }),
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Thử tiếp tục lại" }));
    });
    expect(screen.getByRole("button", { name: "Sai" })).toBeTruthy();
  });

  it("shows resume recovery when reconcileDigestSessionAction rejects on mount", async () => {
    const dayKey = formatLocalDateKey(new Date());
    saveDigestSession({
      v: 1,
      ownerKey: "owner-1",
      topicScope: "__all__",
      dayKey,
      startedAt: "2026-12-16T03:00:00Z",
      sessionSize: 3,
      queueIds: ["1"],
      versions: { "1": "v-1" },
      index: 0,
      revealed: false,
      viewedIds: [],
      deferredIds: [],
      phase: "active",
    });
    actionsMock.reconcileDigestSessionAction.mockRejectedValueOnce(
      new Error("network")
    );

    render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={makeReadyOverview()}
        initialError={null}
      />
    );

    await screen.findByText("Không thể kiểm tra lại phiên ôn.");
    expect(
      screen.getByRole("button", { name: "Thử tiếp tục lại" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bắt đầu mới" })).toBeTruthy();
  });

  it("clears stale promptless cache after finish and scopes excludeIds to the active topic", async () => {
    const initial = makeReadyOverview({
      reviewItems: [
        makeCard("b-code", {
          roadmapSlug: "backend",
          roadmapTitle: "Backend",
          prompt: null,
        }),
        makeCard("a-1", { roadmapSlug: "ai" }),
      ],
      hasMoreCandidates: true,
    });
    render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={initial}
        initialError={null}
      />
    );

    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: makeReadyOverview({
        activeTopic: { id: "t-ai", slug: "ai", title: "AI Engineering" },
        reviewItems: [makeCard("a-code", { roadmapSlug: "ai", prompt: null })],
        hasMoreCandidates: true,
      }),
    });
    fireEvent.click(screen.getByTestId("digest-topic-picker"));
    fireEvent.click(screen.getByRole("button", { name: "AI Engineering" }));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Tìm bài có đoạn trích" })
          .hasAttribute("disabled")
      ).toBe(false)
    );

    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: makeReadyOverview({
        activeTopic: { id: "t-ai", slug: "ai", title: "AI Engineering" },
        reviewItems: [makeCard("a-2", { roadmapSlug: "ai" })],
        hasMoreCandidates: false,
      }),
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Tìm bài có đoạn trích" })
      );
    });
    await screen.findByText("Lesson a-2");
    expect(actionsMock.loadDigestOverviewAction).toHaveBeenLastCalledWith({
      topicSlug: "ai",
      excludeIds: ["a-code"],
    });

    finishCards(1);
    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: makeReadyOverview({
        activeTopic: { id: "t-ai", slug: "ai", title: "AI Engineering" },
        reviewItems: [makeCard("a-3", { roadmapSlug: "ai", prompt: null })],
        hasMoreCandidates: true,
      }),
    });
    fireEvent.click(screen.getByTestId("digest-finish-btn"));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Tìm bài có đoạn trích" })
          .hasAttribute("disabled")
      ).toBe(false)
    );

    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: makeReadyOverview({
        activeTopic: { id: "t-ai", slug: "ai", title: "AI Engineering" },
        reviewItems: [makeCard("a-4", { roadmapSlug: "ai" })],
        hasMoreCandidates: false,
      }),
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Tìm bài có đoạn trích" })
      );
    });
    await screen.findByText("Lesson a-4");
    expect(actionsMock.loadDigestOverviewAction).toHaveBeenLastCalledWith({
      topicSlug: "ai",
      excludeIds: ["a-3"],
    });
  });

  it("renders Today overview, runs full 3-card one-hand session with Undo at last card, and passes axe-core", async () => {
    const overview = makeReadyOverview();
    const { container } = render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={overview}
        initialError={null}
      />
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Hôm nay" })
    ).toBeTruthy();
    expect(screen.getByTestId("digest-metrics-line").textContent).toBe(
      "2 đến hạn · 4 chưa có lịch"
    );
    expect(screen.getByText("Vector Embeddings")).toBeTruthy();
    expect(screen.getByText("Tracing")).toBeTruthy();
    // Shows 3 initially, 4th revealed by Xem thêm
    expect(screen.queryByText("Duplicate Name")).toBeNull();
    await expectNoA11yViolations(container);

    fireEvent.click(screen.getByRole("button", { name: "Xem thêm 1" }));
    expect(screen.getByText("Duplicate Name")).toBeTruthy();

    // Switch session size directly via segmented toggle & close topic dialog with Escape
    fireEvent.click(screen.getByTestId("digest-size-1"));
    expect(
      screen.getByTestId("digest-size-1").getAttribute("aria-checked")
    ).toBe("true");
    expect(screen.getByTestId("digest-start-btn").textContent).toBe(
      "Ôn nhẩm 1 bài"
    );
    fireEvent.click(screen.getByTestId("digest-size-3"));
    expect(screen.getByTestId("digest-start-btn").textContent).toBe(
      "Ôn nhẩm 3 bài"
    );

    fireEvent.click(screen.getByTestId("digest-topic-picker"));
    expect(
      screen.getByRole("dialog", { name: "Chọn Topic ôn nhẩm" })
    ).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Chọn Topic ôn nhẩm" })
      ).toBeNull()
    );

    // Start 3-card session
    fireEvent.click(screen.getByTestId("digest-start-btn"));
    expect(screen.getByText("Bài 1/3")).toBeTruthy();
    await expectNoA11yViolations(container);

    // Card 1: Reveal -> Advance
    fireEvent.click(screen.getByTestId("digest-primary-btn"));
    expect(screen.getByRole("region", { name: "Đoạn gốc" })).toBeTruthy();
    expect(screen.getByText("← Để sau · Tiếp →")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Đã mở đoạn gốc");
    fireEvent.click(screen.getByTestId("digest-primary-btn"));

    // Card 2: Reveal -> Advance
    expect(screen.getByText("Bài 2/3")).toBeTruthy();
    fireEvent.click(screen.getByTestId("digest-primary-btn"));
    fireEvent.click(screen.getByTestId("digest-primary-btn"));

    // Card 3: Defer -> Summary -> Undo back to Card 3 -> Reveal -> Finish round
    expect(screen.getByText("Bài 3/3")).toBeTruthy();
    fireEvent.click(screen.getByTestId("digest-defer-btn"));

    expect(
      screen.getByRole("heading", { level: 1, name: "Hết lượt ôn nhẩm" })
    ).toBeTruthy();
    expect(screen.getByTestId("digest-summary-line").textContent).toBe(
      "Đã xem 2/3 · Để sau 1 · Chưa đổi lịch ôn"
    );
    expect(screen.queryByText(/Đã ôn xong hôm nay/)).toBeNull();
    await expectNoA11yViolations(container);

    // Undo on last card restores Card 3
    fireEvent.click(screen.getByTestId("digest-summary-undo-btn"));
    expect(screen.getByText("Bài 3/3")).toBeTruthy();

    fireEvent.click(screen.getByTestId("digest-primary-btn"));
    fireEvent.click(screen.getByTestId("digest-primary-btn"));
    expect(screen.getByTestId("digest-summary-line").textContent).toBe(
      "Đã xem 3/3 · Để sau 0 · Chưa đổi lịch ôn"
    );
  });

  it("handles defer-all -> Xem lại, invalid topic, error retry, and empty-with-upcoming without saying done", async () => {
    // 1. Duplicate titles in two Topics link to distinct canonical URLs + defer-all works
    const dupOverview = makeReadyOverview({
      dueCount: 2,
      unscheduledCount: 0,
      reviewableTotal: 2,
      reviewItems: [
        makeCard("dup-ai", {
          title: "Cache",
          slug: "cache",
          roadmapSlug: "ai",
          roadmapTitle: "AI Engineering",
        }),
        makeCard("dup-be", {
          title: "Cache",
          slug: "cache-backend",
          roadmapSlug: "backend",
          roadmapTitle: "Backend",
        }),
      ],
    });
    const view = render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={dupOverview}
        initialError={null}
      />
    );
    fireEvent.click(screen.getByTestId("digest-start-btn"));
    fireEvent.click(screen.getByTestId("digest-defer-btn"));
    fireEvent.click(screen.getByTestId("digest-defer-btn"));

    const openLinks = screen.getAllByRole("link", { name: /Mở bài/ });
    expect(openLinks.map((a) => a.getAttribute("href"))).toEqual([
      "/ai/cache",
      "/backend/cache-backend",
    ]);

    fireEvent.click(screen.getByTestId("digest-review-deferred-btn"));
    expect(screen.getByText("Bài 1/2")).toBeTruthy();
    view.unmount();
    clearDigestSession();
    window.sessionStorage.clear();

    // 2. Empty reviewable with upcoming date never says "Đã ôn xong hôm nay"
    const emptyOverview = makeReadyOverview({
      dueCount: 0,
      unscheduledCount: 0,
      reviewableTotal: 0,
      reviewItems: [],
      nextUpcoming: {
        id: "u1",
        slug: "u1",
        title: "Eval Harness",
        roadmapSlug: "ai",
        roadmapTitle: "AI Engineering",
        nextReviewAt: "2026-12-20T10:00:00Z",
      },
    });
    const emptyView = render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={emptyOverview}
        initialError={null}
      />
    );
    expect(
      screen.getByText("Chưa có bài đến hạn hoặc chưa có lịch.")
    ).toBeTruthy();
    expect(screen.getByText(/Lịch tiếp theo: Eval Harness/)).toBeTruthy();
    expect(screen.queryByText(/Đã ôn xong hôm nay/)).toBeNull();
    emptyView.unmount();
    clearDigestSession();
    window.sessionStorage.clear();

    // 3. Error + Retry
    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: makeReadyOverview(),
    });
    render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={null}
        initialError="Không thể tải danh sách ôn tập."
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() =>
      expect(screen.getByTestId("digest-metrics-line")).toBeTruthy()
    );
  });

  it("reconciles saved session on mount and clears + redirects on unauthorized", async () => {
    const dayKey = formatLocalDateKey(new Date());
    saveDigestSession({
      v: 1,
      ownerKey: "owner-1",
      topicScope: "__all__",
      dayKey,
      startedAt: "2026-12-16T03:00:00Z",
      sessionSize: 3,
      queueIds: ["1", "2"],
      versions: { "1": "v-1", "2": "v-2" },
      index: 1,
      revealed: false,
      viewedIds: ["1"],
      deferredIds: [],
      phase: "active",
    });

    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      items: [makeCard("1"), makeCard("2", { title: "Hybrid Search" })],
      skipped: { deleted: 0, reviewed: 0, movedOrInvalid: 0, noPrompt: 0 },
    });

    const resumed = render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={makeReadyOverview()}
        initialError={null}
      />
    );
    await waitFor(() => expect(screen.getByText("Bài 2/2")).toBeTruthy());
    resumed.unmount();

    // When an earlier card in the queue was deleted, resume lands on the preserved current card
    saveDigestSession({
      v: 1,
      ownerKey: "owner-1",
      topicScope: "__all__",
      dayKey,
      startedAt: "2026-12-16T03:00:00Z",
      sessionSize: 3,
      queueIds: ["1", "2", "3"],
      versions: { "1": "v-1", "2": "v-2", "3": "v-3" },
      index: 1,
      revealed: false,
      viewedIds: ["1"],
      deferredIds: [],
      phase: "active",
    });
    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      items: [
        makeCard("2", { title: "Hybrid Search" }),
        makeCard("3", { title: "Reranking" }),
      ],
      skipped: { deleted: 1, reviewed: 0, movedOrInvalid: 0, noPrompt: 0 },
    });
    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: makeReadyOverview({
        reviewItems: [makeCard("2", { title: "Hybrid Search" }), makeCard("3")],
      }),
    });
    const shifted = render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={makeReadyOverview()}
        initialError={null}
      />
    );
    await waitFor(() => expect(screen.getByText("Bài 1/2")).toBeTruthy());
    expect(
      screen.getByRole("heading", { level: 1, name: "Hybrid Search" })
    ).toBeTruthy();
    shifted.unmount();

    // Unauthorized reconcile clears storage and redirects to /login
    saveDigestSession({
      v: 1,
      ownerKey: "owner-1",
      topicScope: "__all__",
      dayKey,
      startedAt: "2026-12-16T03:00:00Z",
      sessionSize: 3,
      queueIds: ["1"],
      versions: { "1": "v-1" },
      index: 0,
      revealed: false,
      viewedIds: [],
      deferredIds: [],
      phase: "active",
    });
    actionsMock.reconcileDigestSessionAction.mockResolvedValueOnce({
      ok: false,
      unauthorized: true,
    });

    render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={makeReadyOverview()}
        initialError={null}
      />
    );
    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenCalledWith(
        "/login?callbackUrl=%2Fdigest"
      )
    );
    expect(window.sessionStorage.getItem("cgent:digest:session:v1")).toBeNull();
  });

  it("supports tap-to-reveal, keyboard shortcuts, single intro heading, direct row start, promptless toggle, and client skeleton", async () => {
    // 1. Client skeleton renders when overview is null without error
    const skelView = render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={null}
        initialError={null}
      />
    );
    expect(
      screen.getByRole("status", { name: "Đang tải danh sách ôn tập" })
    ).toBeTruthy();
    skelView.unmount();

    // 2. Promptless toggle, direct row tap, single intro heading, tap-to-reveal & keyboard shortcuts
    const mixedOverview = makeReadyOverview({
      reviewItems: [
        makeCard("intro-1", {
          title: "Compaction Strategy",
          slug: "compaction-strategy",
          prompt: {
            kind: "intro",
            promptTopic: "Compaction Strategy",
            excerptParagraphs: [
              "Compaction tóm tắt hội thoại cũ để giữ context window ổn định.",
            ],
            anchor: null,
            truncated: false,
          },
        }),
        makeCard("h-2", { title: "Prompt Caching", slug: "prompt-caching" }),
        makeCard("code-3", {
          title: "Code Stub",
          slug: "code-stub",
          prompt: null,
        }),
      ],
    });
    render(
      <DigestWorkspace
        ownerKey="owner-1"
        initialOverview={mixedOverview}
        initialError={null}
      />
    );

    expect(screen.queryByText("Code Stub")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: /1 bài chưa có đoạn trích/ })
    );
    expect(screen.getByText("Code Stub")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Mở Compaction Strategy trong Reader" })
        .getAttribute("href")
    ).toBe("/ai/compaction-strategy");

    // Start 3-card session on intro-1 to verify single <h1>, tap-to-reveal, and keyboard shortcuts
    fireEvent.click(screen.getByTestId("digest-start-btn"));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "Compaction Strategy" })
    ).toBeTruthy();

    const stage = screen.getByTestId("digest-swipe-stage");
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 390,
      top: 0,
      bottom: 600,
      width: 390,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const promptEl = screen.getByText("Bạn còn nhớ gì về");
    act(() => {
      dispatchPointer(promptEl, "pointerdown", { clientX: 160, clientY: 200 });
      dispatchPointer(stage, "pointerup", { clientX: 160, clientY: 200 });
    });
    expect(screen.getByRole("region", { name: "Đoạn gốc" })).toBeTruthy();

    // ArrowRight advances to h-2; ArrowLeft defers h-2 -> moves to Summary when ending 2-card? Queue has 2 eligible cards!
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByText("Bài 2/2")).toBeTruthy();
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(
      screen.getByRole("heading", { level: 1, name: "Hết lượt ôn nhẩm" })
    ).toBeTruthy();

    // Z restores when inside active session after undo->Space check
    fireEvent.click(screen.getByTestId("digest-summary-undo-btn"));
    expect(screen.getByText("Bài 2/2")).toBeTruthy();
    fireEvent.keyDown(document, { key: " " });
    expect(screen.getByRole("region", { name: "Đoạn gốc" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "z" });
    expect(screen.queryByRole("region", { name: "Đoạn gốc" })).toBeNull();

    // Clicking a row on Hôm nay opens single-card session directly
    actionsMock.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner-1",
      overview: mixedOverview,
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dừng phiên" }));
    });
    fireEvent.click(
      await screen.findByRole("button", { name: /Prompt Caching/ })
    );
    expect(screen.getByText("Bài 1/1")).toBeTruthy();
  });
});

describe("useDigestSwipe gesture guards and thresholds", () => {
  beforeEach(() => {
    vi.stubGlobal("innerWidth", 390);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(["child", "stage", "cancel"])(
    "handles touch capture loss on %s",
    (origin) => {
      const onSwipe = vi.fn();
      render(<SwipeHarness onSwipe={onSwipe} />);
      const stage = screen.getByTestId("swipe-stage");
      const child = screen.getByText("Đoạn văn bản ôn nhẩm");
      vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 390, 600)
      );
      dispatchPointer(child, "pointerdown", { clientX: 270, clientY: 200 });
      dispatchPointer(child, "pointermove", { clientX: 235, clientY: 200 });
      dispatchPointer(
        origin === "stage" ? stage : child,
        origin === "cancel" ? "pointercancel" : "lostpointercapture",
        { clientX: 200, clientY: 200 }
      );
      dispatchPointer(stage, "pointermove", { clientX: 95, clientY: 200 });
      dispatchPointer(stage, "pointerup", { clientX: 80, clientY: 200 });
      if (origin === "child") expect(onSwipe).toHaveBeenCalledWith("left");
      else expect(onSwipe).not.toHaveBeenCalled();
    }
  );

  it("evaluates axis lock (8px, 1.5x) and release threshold (20%) purely", () => {
    expect(evaluateSwipeLock(5, 2)).toBe("pending");
    expect(evaluateSwipeLock(9, 12)).toBe("ignore");
    expect(evaluateSwipeLock(12, 8)).toBe("drag");
    expect(evaluateSwipeRelease(77, 390)).toBeNull();
    expect(evaluateSwipeRelease(78, 390)).toBe("right");
    expect(evaluateSwipeRelease(-78, 390)).toBe("left");
  });

  it("handles edge guard, vertical scroll, pull-back cancel, multi-touch, interactive targets, and reduced motion", () => {
    const onSwipe = vi.fn();
    render(<SwipeHarness onSwipe={onSwipe} />);
    const stage = screen.getByTestId("swipe-stage");
    const content = screen.getByTestId("swipe-content");
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 390,
      top: 0,
      bottom: 600,
      width: 390,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Edge guard (<=24px and >=366px) ignored
    dispatchPointer(content, "pointerdown", { clientX: 16, clientY: 200 });
    dispatchPointer(stage, "pointermove", { clientX: 180, clientY: 200 });
    dispatchPointer(stage, "pointerup", { clientX: 180, clientY: 200 });
    expect(onSwipe).not.toHaveBeenCalled();

    // Vertical scroll ignored
    dispatchPointer(content, "pointerdown", { clientX: 180, clientY: 200 });
    dispatchPointer(stage, "pointermove", { clientX: 192, clientY: 220 });
    dispatchPointer(stage, "pointerup", { clientX: 280, clientY: 220 });
    expect(onSwipe).not.toHaveBeenCalled();

    // Interactive target & <pre> ignored
    dispatchPointer(screen.getByTestId("inside-button"), "pointerdown", {
      clientX: 120,
      clientY: 200,
    });
    dispatchPointer(stage, "pointermove", { clientX: 250, clientY: 200 });
    dispatchPointer(stage, "pointerup", { clientX: 250, clientY: 200 });
    dispatchPointer(screen.getByTestId("inside-pre"), "pointerdown", {
      clientX: 120,
      clientY: 200,
    });
    dispatchPointer(stage, "pointermove", { clientX: 250, clientY: 200 });
    dispatchPointer(stage, "pointerup", { clientX: 250, clientY: 200 });
    expect(onSwipe).not.toHaveBeenCalled();

    // Pull-back below 20% cancels
    dispatchPointer(content, "pointerdown", { clientX: 120, clientY: 200 });
    dispatchPointer(stage, "pointermove", { clientX: 230, clientY: 200 });
    expect(stage.dataset.swipeReady).toBe("true");
    dispatchPointer(stage, "pointerup", { clientX: 150, clientY: 200 });
    expect(onSwipe).not.toHaveBeenCalled();

    // Multi-touch cancels
    dispatchPointer(content, "pointerdown", {
      clientX: 120,
      clientY: 200,
      pointerId: 1,
    });
    dispatchPointer(stage, "pointermove", {
      clientX: 220,
      clientY: 200,
      pointerId: 1,
    });
    dispatchPointer(content, "pointerdown", {
      clientX: 160,
      clientY: 200,
      pointerId: 2,
    });
    dispatchPointer(stage, "pointerup", {
      clientX: 260,
      clientY: 200,
      pointerId: 1,
    });
    dispatchPointer(stage, "pointerup", {
      clientX: 260,
      clientY: 200,
      pointerId: 2,
    });
    expect(onSwipe).not.toHaveBeenCalled();

    // Valid right swipe + reduced motion skips transform animation
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation(() => ({ matches: true }))
    );
    dispatchPointer(content, "pointerdown", {
      clientX: 100,
      clientY: 200,
      pointerId: 3,
    });
    dispatchPointer(stage, "pointermove", {
      clientX: 210,
      clientY: 202,
      pointerId: 3,
    });
    expect(content.style.transform).toBe("");
    dispatchPointer(stage, "pointerup", {
      clientX: 210,
      clientY: 202,
      pointerId: 3,
    });
    expect(onSwipe).toHaveBeenCalledTimes(1);
    expect(onSwipe).toHaveBeenCalledWith("right");

    // Visibility hidden cancels active drag
    dispatchPointer(content, "pointerdown", {
      clientX: 100,
      clientY: 200,
      pointerId: 4,
    });
    dispatchPointer(stage, "pointermove", {
      clientX: 210,
      clientY: 200,
      pointerId: 4,
    });
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    dispatchPointer(stage, "pointerup", {
      clientX: 210,
      clientY: 200,
      pointerId: 4,
    });
    expect(onSwipe).toHaveBeenCalledTimes(1);
  });
});
