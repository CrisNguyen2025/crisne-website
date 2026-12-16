// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createInitialDigestState,
  digestReducer,
  resolveSwipeAction,
} from "@/lib/roadmap/digest-reducer";
import {
  clearDigestSession,
  loadDigestSession,
  loadDigestSessionSize,
  saveDigestSession,
  saveDigestSessionSize,
} from "@/hooks/use-digest-session-storage";

describe("digestReducer", () => {
  it("supports reveal -> advance -> summary and prevents skipping reveal on advance", () => {
    let state = createInitialDigestState("__all__", 3);
    state = digestReducer(state, {
      type: "start",
      queueIds: ["l1", "l2", "l1"], // duplicate ID deduplicated
      startedAt: "2026-12-16T03:00:00Z",
    });

    expect(state.phase).toBe("active");
    expect(state.queueIds).toEqual(["l1", "l2"]);
    expect(state.index).toBe(0);
    expect(state.revealed).toBe(false);

    // Advance before reveal must be a no-op
    const blocked = digestReducer(state, { type: "advance" });
    expect(blocked).toBe(state);
    expect(resolveSwipeAction(false, "right")).toBe("reveal");
    expect(resolveSwipeAction(true, "right")).toBe("advance");
    expect(resolveSwipeAction(false, "left")).toBe("defer");

    state = digestReducer(state, { type: "reveal" });
    expect(state.revealed).toBe(true);

    state = digestReducer(state, { type: "advance" });
    expect(state.phase).toBe("active");
    expect(state.index).toBe(1);
    expect(state.revealed).toBe(false);
    expect(state.viewedIds).toEqual(["l1"]);

    // Defer on last card transitions to summary and still allows Undo
    state = digestReducer(state, { type: "defer" });
    expect(state.phase).toBe("summary");
    expect(state.viewedIds).toEqual(["l1"]);
    expect(state.deferredIds).toEqual(["l2"]);
    expect(state.lastSnapshot).not.toBeNull();

    // Undo from summary restores exact last card & counts (single-step)
    state = digestReducer(state, { type: "undo" });
    expect(state.phase).toBe("active");
    expect(state.index).toBe(1);
    expect(state.revealed).toBe(false);
    expect(state.deferredIds).toEqual([]);
    expect(state.lastSnapshot).toBeNull();

    // Second undo is a no-op
    const afterSecondUndo = digestReducer(state, { type: "undo" });
    expect(afterSecondUndo).toBe(state);
  });

  it("handles defer-all without loops, reconcile_queue, resume clamping, and finish", () => {
    let state = createInitialDigestState("ai", 3);
    state = digestReducer(state, { type: "start", queueIds: ["a", "b", "c"] });
    state = digestReducer(state, { type: "defer" });
    state = digestReducer(state, { type: "defer" });
    state = digestReducer(state, { type: "defer" });

    expect(state.phase).toBe("summary");
    expect(state.deferredIds).toEqual(["a", "b", "c"]);
    expect(state.viewedIds).toEqual([]);

    // Reconcile drops deleted 'b'
    state = digestReducer(state, {
      type: "reconcile_queue",
      validIds: ["a", "c"],
      notice: "Đã bỏ qua 1 bài đã xoá.",
    });
    expect(state.queueIds).toEqual(["a", "c"]);
    expect(state.deferredIds).toEqual(["a", "c"]);

    // Resume clamps out-of-range index to summary and deduplicates disjoint sets
    const resumed = digestReducer(createInitialDigestState("ai", 3), {
      type: "resume",
      topicScope: "ai",
      sessionSize: 1,
      startedAt: "2026-12-16T03:00:00Z",
      queueIds: ["a", "c"],
      index: 5,
      revealed: true,
      viewedIds: ["a", "c"],
      deferredIds: ["c"],
      phase: "active",
    });
    expect(resumed.phase).toBe("summary");
    expect(resumed.viewedIds).toEqual(["a"]);
    expect(resumed.deferredIds).toEqual(["c"]);

    const finished = digestReducer(resumed, { type: "finish" });
    expect(finished.phase).toBe("home");
    expect(finished.queueIds).toEqual([]);
  });

  it("contains zero network or DB mutation calls in digest-reducer.ts", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "lib/roadmap/digest-reducer.ts"),
      "utf-8"
    );
    expect(src).not.toMatch(/\bfetch\s*\(/);
    expect(src).not.toContain("prisma");
    expect(src).not.toContain("markReviewed");
    expect(src).not.toContain("updateItemStatus");
    expect(src).not.toContain("nextReviewAt");
  });
});

describe("use-digest-session-storage", () => {
  beforeEach(() => {
    clearDigestSession();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearDigestSession();
    window.sessionStorage.clear();
  });

  it("persists only metadata (no lesson titles, excerpts, or tokens) and clears on owner or day mismatch", () => {
    saveDigestSession({
      v: 1,
      ownerKey: "owner-a",
      topicScope: "__all__",
      dayKey: "2026-12-16",
      startedAt: "2026-12-16T03:00:00Z",
      sessionSize: 3,
      queueIds: ["id-1", "id-2"],
      versions: { "id-1": "v1", "id-2": "v2" },
      index: 1,
      revealed: true,
      viewedIds: ["id-1"],
      deferredIds: [],
      phase: "active",
    });

    const raw = window.sessionStorage.getItem("cgent:digest:session:v1") ?? "";
    expect(raw).toContain("id-1");
    expect(raw).not.toContain("Cosine");
    expect(raw).not.toContain("excerpt");

    expect(loadDigestSession("owner-a", "__all__", "2026-12-16")?.index).toBe(1);
    expect(loadDigestSession("owner-a", "ai", "2026-12-16")).toBeNull();
    // Switching Owner clears previous session so nothing leaks after logout/switch
    expect(loadDigestSession("owner-b", "__all__", "2026-12-16")).toBeNull();
    expect(window.sessionStorage.getItem("cgent:digest:session:v1")).toBeNull();

    saveDigestSession({
      v: 1,
      ownerKey: "owner-a",
      topicScope: "__all__",
      dayKey: "2026-12-15",
      startedAt: "2026-12-15T03:00:00Z",
      sessionSize: 1,
      queueIds: ["id-1"],
      versions: { "id-1": "v1" },
      index: 0,
      revealed: false,
      viewedIds: [],
      deferredIds: [],
      phase: "active",
    });
    expect(loadDigestSession("owner-a", "__all__", "2026-12-16")).toBeNull();
  });

  it("falls back to RAM when sessionStorage throws and isolates sessionSize preference by owner", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });

    saveDigestSessionSize("owner-a", 1);
    expect(loadDigestSessionSize("owner-a")).toBe(1);
    expect(loadDigestSessionSize("owner-b")).toBe(3);

    saveDigestSession({
      v: 1,
      ownerKey: "owner-a",
      topicScope: "__all__",
      dayKey: "2026-12-16",
      startedAt: "2026-12-16T03:00:00Z",
      sessionSize: 1,
      queueIds: ["id-ram"],
      versions: { "id-ram": "v1" },
      index: 0,
      revealed: false,
      viewedIds: [],
      deferredIds: [],
      phase: "active",
    });
    expect(loadDigestSession("owner-a", "__all__", "2026-12-16")?.queueIds).toEqual(["id-ram"]);
  });
});
