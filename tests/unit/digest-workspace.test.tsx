// @vitest-environment jsdom
import type { AnchorHTMLAttributes } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { practiceFixtures } from "../fixtures/digest-practice";
import { expectNoA11yViolations } from "../setup/a11y";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const actions = vi.hoisted(() => ({
  loadDigestOverviewAction: vi.fn(),
  reconcileDigestSessionAction: vi.fn(),
  recordDigestReviewAction: vi.fn(),
  undoDigestReviewAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/app/digest/actions", () => actions);
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { DigestWorkspace } from "@/components/digest/DigestWorkspace";
import { clearDigestSession } from "@/hooks/use-digest-session-storage";
import { computeFsrsNextReview } from "@/lib/roadmap/fsrs";
import type {
  DigestPendingReview,
  DigestReadyOverview,
  DigestReviewItem,
  DigestSchedule,
} from "@/lib/roadmap/digest-types";

const KEY = "cgent:digest:session:v3";
const NONE_SKIPPED = {
  deleted: 0,
  reviewed: 0,
  noPrompt: 0,
  movedOrInvalid: 0,
};
const schedule = (days: number | null): DigestSchedule => ({
  reviewIntervalDays: days,
  easeScore: days === null ? null : 2.5,
  nextReviewAt: days === null ? null : "2026-12-15T00:00:00.000Z",
  statusUpdatedAt: "2026-12-01T00:00:00.000Z",
  reviewFacet: null,
});

function makeCard(
  id: string,
  days: number | null = 3,
  overrides: Partial<DigestReviewItem> = {}
): DigestReviewItem {
  return {
    id,
    slug: `slug-${id}`,
    title: `Lesson ${id}`,
    section: null,
    roadmapSlug: "ai",
    roadmapTitle: "AI",
    bucket: days === null ? "unscheduled" : "due",
    schedule: schedule(days),
    prompt: {
      facet: "mechanism",
      question: `Lesson ${id} chạy thế nào?`,
      blocks: [
        { kind: "text", text: `Đoạn gốc của ${id}.` },
        { kind: "code", text: `const x${id} = 1;` },
      ],
      anchor: "co-che",
      truncated: false,
    },
    ...overrides,
  };
}

function quizCard(i: number, questionIndex: number, days = 3) {
  return makeCard(`q${i}`, days, {
    practice: {
      revision: 1,
      question: practiceFixtures[i].questions[questionIndex],
    },
  });
}

function makeOverview(
  items: DigestReviewItem[],
  overrides: Partial<DigestReadyOverview> = {}
): DigestReadyOverview {
  return {
    kind: "ready",
    topics: [{ id: "t", slug: "ai", title: "AI" }],
    activeTopic: null,
    nowIso: new Date().toISOString(),
    dueCount: items.length,
    unscheduledCount: 0,
    reviewableTotal: items.length,
    totalLessonsInScope: items.length,
    reviewItems: items,
    knownIntervals: items.map((item) => ({
      id: item.id,
      reviewIntervalDays: item.schedule.reviewIntervalDays,
    })),
    nextUpcoming: null,
    learningItems: [],
    suggestedTarget: null,
    ...overrides,
  };
}

function open(overview: DigestReadyOverview, hasStarted = true) {
  const view = render(
    <DigestWorkspace
      ownerKey="owner"
      initialOverview={overview}
      initialError={null}
    />
  );
  if (hasStarted) fireEvent.click(screen.getByTestId("digest-start-btn"));
  return view;
}

const tap = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};
const press = async (key: string, init: KeyboardEventInit = {}) => {
  await act(async () => {
    fireEvent.keyDown(document, { key, ...init });
  });
};
const tile = (position: number) =>
  screen.getAllByTestId("digest-tile")[position].dataset;
const saved = () => JSON.parse(window.sessionStorage.getItem(KEY) ?? "null");

function reconcileWith(items: DigestReviewItem[], skipped = NONE_SKIPPED) {
  actions.reconcileDigestSessionAction.mockResolvedValueOnce({
    ok: true,
    ownerKey: "owner",
    items,
    skipped,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  clearDigestSession();
  actions.recordDigestReviewAction.mockImplementation(
    async ({ outcome, reviewedAt, before }: DigestPendingReview) => {
      const next = computeFsrsNextReview({
        intervalDays: before.reviewIntervalDays,
        easeScore: before.easeScore,
        outcome,
        now: new Date(reviewedAt),
      });
      return {
        ok: true,
        ownerKey: "owner",
        result: {
          kind: "ok",
          schedule: {
            ...next,
            nextReviewAt: next.nextReviewAt.toISOString(),
            statusUpdatedAt: reviewedAt,
            reviewFacet: "practice",
          },
        },
      };
    }
  );
  actions.undoDigestReviewAction.mockImplementation(async ({ before }) => ({
    ok: true,
    ownerKey: "owner",
    result: { kind: "ok", schedule: before },
  }));
  actions.loadDigestOverviewAction.mockResolvedValue({
    ok: true,
    ownerKey: "owner",
    overview: makeOverview([]),
  });
});
afterEach(() => {
  cleanup();
  clearDigestSession();
});

describe("round flow", () => {
  it("runs a round, records each lesson once and shows tier moves", async () => {
    const { container } = open(
      makeOverview([
        quizCard(0, 0),
        makeCard("b", 3),
        makeCard("c", null),
        makeCard("d"),
      ]),
      false
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "3 bài cần ôn"
    );
    expect(screen.getByText("Còn 1 bài")).toBeTruthy();
    await expectNoA11yViolations(container);
    await tap("Ôn 3 bài");
    await expectNoA11yViolations(container);

    await tap(/^Sai/);
    expect(screen.getByRole("heading", { name: "Đúng" })).toBeTruthy();
    expect(screen.getByText("const xq0 = 1;")).toBeTruthy();
    expect(tile(0)).toMatchObject({ tier: "2", tone: "remembered" });
    await tap(/^Đoán/);
    expect(tile(0).tier).toBe("1");
    await tap(/^Dễ/);
    expect(tile(0).tier).toBe("2");
    expect(actions.recordDigestReviewAction).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
    await tap("Bài tiếp");
    expect(actions.recordDigestReviewAction.mock.calls[0][0]).toMatchObject({
      lessonId: "q0",
      facet: "mechanism",
      outcome: "easy",
    });

    await tap("Mở đáp án");
    expect(screen.getByText("Đoạn gốc của b.")).toBeTruthy();
    await tap(/^Quên/);
    expect(tile(1)).toMatchObject({ tier: "1", tone: "lapsed" });
    await tap("Để sau");

    expect(actions.recordDigestReviewAction).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "1 bài lên bậc\n1 bài gặp lại mai"
    );
    expect(screen.getByText("Để sau, giữ nguyên lịch")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("retries forgotten lessons without writing, also after a reload", async () => {
    const items = [makeCard("a")];
    const view = open(
      makeOverview([...items, makeCard("z", 3, { prompt: null })])
    );
    await tap("Mở đáp án");
    await tap(/^Quên/);
    expect(screen.getByTestId("digest-continue-btn").textContent).toBe(
      "Ôn lại 1 bài quên"
    );
    await tap("Ôn lại 1 bài quên");
    await tap("Mở đáp án");
    view.unmount();

    reconcileWith(items);
    open(makeOverview([]), false);
    await screen.findByText("Ôn lại bài quên");
    expect(
      actions.reconcileDigestSessionAction.mock.calls[0][0].recordedIds
    ).toEqual(["a"]);
    await tap(/^Nhớ/);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Đã ôn lại bài quên"
    );
    expect(tile(0).tone).toBe("lapsed");
    expect(actions.recordDigestReviewAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("digest-continue-btn")).toBeNull();
  });

  it("offers the next batch without repeating lessons", async () => {
    open(makeOverview(["1", "2", "3", "4"].map((id) => makeCard(id))));
    for (let i = 0; i < 3; i += 1) {
      await tap("Mở đáp án");
      await tap(/^Nhớ/);
    }
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Cả 3 bài đã lên bậc"
    );
    await tap("Ôn tiếp 1 bài");
    expect(
      screen.getByRole("heading", { name: "Lesson 4 chạy thế nào?" })
    ).toBeTruthy();
  });
});

describe("saving", () => {
  it("retries a lost save with the same time and grade, and locks the grades", async () => {
    open(makeOverview([quizCard(0, 0)]));
    await tap(/^Sai/);
    actions.recordDigestReviewAction.mockRejectedValueOnce(
      new Error("offline")
    );
    await tap("Xem kết quả");
    expect(screen.getByRole("alert").textContent).toContain("Chưa lưu được");
    expect(
      screen.getByRole("button", { name: /^Dễ/ }).hasAttribute("disabled")
    ).toBe(true);
    await tap("Thử lại");
    const [first, second] = actions.recordDigestReviewAction.mock.calls;
    expect(second[0]).toEqual(first[0]);
    expect(screen.getByTestId("digest-finish-btn")).toBeTruthy();
  });

  it("ignores a second tap while saving", async () => {
    open(makeOverview([makeCard("a"), makeCard("b")]));
    await tap("Mở đáp án");
    const button = screen.getByRole("button", { name: /^Nhớ/ });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(actions.recordDigestReviewAction).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Bài 2 trên 2")).toBeTruthy();
  });

  it("moves on without a record when the lesson was reviewed elsewhere", async () => {
    open(makeOverview([makeCard("a"), makeCard("b")]));
    await tap("Mở đáp án");
    actions.recordDigestReviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner",
      result: { kind: "conflict", schedule: schedule(30) },
    });
    await tap(/^Nhớ/);
    expect(screen.getByText(/đã ôn ở nơi khác/)).toBeTruthy();
    expect(saved().records).toEqual({});
    expect(tile(0).tier).toBe("3");
  });

  it.each([true, false])(
    "settles a pending save after a reload (written: %s)",
    async (isWritten) => {
      const items = [makeCard("a"), makeCard("b")];
      const view = open(makeOverview(items));
      await tap("Mở đáp án");
      actions.recordDigestReviewAction.mockRejectedValueOnce(
        new Error("offline")
      );
      await tap(/^Nhớ/);
      const { pending } = saved();
      view.unmount();
      reconcileWith([
        isWritten
          ? {
              ...items[0],
              schedule: {
                ...schedule(8),
                statusUpdatedAt: pending.reviewedAt.replace("Z", "+00:00"),
              },
            }
          : items[0],
        items[1],
      ]);
      open(makeOverview(items), false);
      await screen.findByText(isWritten ? "Bài 2 trên 2" : "Bài 1 trên 2");
      expect(saved().pending).toBeNull();
      expect(Object.keys(saved().records)).toEqual(isWritten ? ["a"] : []);
    }
  );

  it("undoes step by step and restores the schedule first", async () => {
    open(makeOverview([makeCard("a"), makeCard("b")]));
    await tap("Mở đáp án");
    await tap(/^Nhớ/);
    await tap("Mở đáp án");
    await tap("Hoàn tác");
    expect(actions.undoDigestReviewAction).not.toHaveBeenCalled();
    actions.undoDigestReviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner",
      result: { kind: "conflict", schedule: schedule(30) },
    });
    await tap("Hoàn tác");
    expect(screen.getByText("Bài 2 trên 2")).toBeTruthy();
    await tap("Hoàn tác");
    expect(screen.getByText("Bài 1 trên 2")).toBeTruthy();
    expect(saved().records).toEqual({});
    expect(screen.queryByTestId("digest-undo-btn")).toBeNull();
    await tap("Mở đáp án");
    await tap(/^Nhớ/);
    expect(actions.recordDigestReviewAction.mock.calls[1][0].before).toEqual(
      schedule(3)
    );
  });
});

describe("session upkeep", () => {
  it("stores ids only, drops a changed question and keeps the rest", async () => {
    const items = [quizCard(0, 0), makeCard("b")];
    open(makeOverview(items));
    await tap(/^Sai/);
    const raw = window.sessionStorage.getItem(KEY) ?? "";
    for (const text of ["Reranking", "Lesson", "correctOptionId", "Đoạn gốc"])
      expect(raw).not.toContain(text);
    reconcileWith([{ ...items[0], practice: undefined }, items[1]]);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByText("Câu hỏi đã thay đổi.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mở đáp án" })).toBeTruthy();
  });

  it("removes a deleted lesson, and goes home when none is left", async () => {
    const items = [makeCard("a"), makeCard("b")];
    open(makeOverview(items));
    reconcileWith([items[1]], { ...NONE_SKIPPED, deleted: 1 });
    await act(async () => {
      window.dispatchEvent(new Event("roadmap:updated"));
    });
    expect(screen.getByText("Bài 1 trên 1")).toBeTruthy();
    expect(screen.getByText("Đã bỏ qua 1 bài đã xoá.")).toBeTruthy();
    reconcileWith([], { ...NONE_SKIPPED, deleted: 1 });
    await act(async () => {
      window.dispatchEvent(new Event("roadmap:updated"));
    });
    expect(screen.getByText("Hôm nay")).toBeTruthy();
    expect(saved()).toBeNull();
  });

  it("hides the question when the check fails, then resumes", async () => {
    const items = [makeCard("a")];
    open(makeOverview(items));
    actions.reconcileDigestSessionAction.mockRejectedValueOnce(
      new Error("offline")
    );
    await act(async () => {
      window.dispatchEvent(new Event("roadmap:updated"));
    });
    expect(screen.queryByRole("button", { name: "Mở đáp án" })).toBeNull();
    reconcileWith(items);
    await tap("Thử tiếp tục lại");
    expect(screen.getByRole("button", { name: "Mở đáp án" })).toBeTruthy();
  });

  it("clears the session and asks to sign in again when access is lost", async () => {
    open(makeOverview([makeCard("a")]));
    await tap("Mở đáp án");
    actions.recordDigestReviewAction.mockResolvedValueOnce({
      ok: false,
      unauthorized: true,
    });
    await tap(/^Nhớ/);
    expect(router.replace).toHaveBeenCalledWith("/login?callbackUrl=%2Fdigest");
    expect(saved()).toBeNull();
  });
});

describe("keyboard", () => {
  it("answers, continues, defers and undoes", async () => {
    open(makeOverview([quizCard(0, 0), makeCard("b")]));
    await press("2", { ctrlKey: true });
    expect(screen.queryByRole("heading", { name: "Đúng" })).toBeNull();
    await press("2");
    expect(screen.getByRole("heading", { name: "Đúng" })).toBeTruthy();
    await press("Enter");
    expect(screen.getByText("Bài 2 trên 2")).toBeTruthy();
    await press("z");
    expect(screen.getByText("Bài 1 trên 2")).toBeTruthy();
    await press("s");
    await press("Enter");
    expect(screen.getByRole("heading", { name: "So với đáp án" })).toBeTruthy();
    // Đang xem đáp án thì không để sau, tránh bỏ lỡ việc chấm
    await press("s");
    expect(screen.getByText("Bài 2 trên 2")).toBeTruthy();
  });

  it("leaves Enter to a focused button and stops while the menu is open", async () => {
    open(makeOverview([makeCard("a")]));
    const defer = screen.getByRole("button", { name: "Để sau" });
    fireEvent.keyDown(defer, { key: "Enter" });
    expect(screen.queryByRole("heading", { name: "So với đáp án" })).toBeNull();
    await tap("Tuỳ chọn phiên");
    await press("s");
    expect(within(document.body).getByText("Bài 1 trên 1")).toBeTruthy();
  });
});

describe("home states", () => {
  it("shows the next lesson when nothing is due", async () => {
    const { container } = open(
      makeOverview([], {
        totalLessonsInScope: 2,
        knownIntervals: [{ id: "x", reviewIntervalDays: 70 }],
        nextUpcoming: {
          id: "x",
          slug: "x",
          title: "Sắp tới",
          roadmapSlug: "ai",
          roadmapTitle: "AI",
          nextReviewAt: "2027-01-01T00:00:00Z",
        },
        learningItems: [
          {
            id: "l",
            slug: "l",
            title: "Đang đọc",
            roadmapSlug: "ai",
            roadmapTitle: "AI",
            activeSince: "2026-12-01T00:00:00Z",
            isStale: true,
          },
        ],
      }),
      false
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Không có bài đến hạn"
    );
    expect(
      screen
        .getByRole("link", { name: "Đọc tiếp bài đang học" })
        .getAttribute("href")
    ).toBe("/ai/l");
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain(
      "Vững 1 bài"
    );
    await expectNoA11yViolations(container);
  });

  it("looks past a page without any prompt", async () => {
    open(
      makeOverview([makeCard("a", 3, { prompt: null })], {
        hasMoreCandidates: true,
      }),
      false
    );
    actions.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner",
      overview: makeOverview([makeCard("b")]),
    });
    await tap("Tìm bài có đoạn để hỏi");
    expect(actions.loadDigestOverviewAction).toHaveBeenCalledWith({
      topicSlug: undefined,
      excludeIds: ["a"],
    });
    expect(screen.getByText("Bài 1 trên 1")).toBeTruthy();
  });

  it("recovers from a load error and changes topic", async () => {
    render(
      <DigestWorkspace
        ownerKey="owner"
        initialOverview={null}
        initialError="Không thể tải danh sách ôn tập."
      />
    );
    actions.loadDigestOverviewAction.mockResolvedValueOnce({
      ok: true,
      ownerKey: "owner",
      overview: makeOverview([makeCard("a")]),
    });
    await tap("Thử lại");
    expect(screen.getByTestId("digest-start-btn")).toBeTruthy();
    fireEvent.click(screen.getByTestId("digest-topic-picker"));
    await tap("AI");
    expect(router.replace).toHaveBeenCalledWith("/digest?topic=ai");
  });

  it("caps drawn tiles but keeps the real count", () => {
    open(
      makeOverview([makeCard("a", null)], {
        knownIntervals: Array.from({ length: 40 }, (_, i) => ({
          id: i ? `k${i}` : "a",
          reviewIntervalDays: null,
        })),
      }),
      false
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain(
      "Chưa ôn 40 bài"
    );
    expect(screen.getByRole("img").children.length).toBe(5 + 6);
  });
});
