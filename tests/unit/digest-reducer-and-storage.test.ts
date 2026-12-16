// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearDigestSession,
  loadDigestSession,
  saveDigestSession,
} from "@/hooks/use-digest-session-storage";
import {
  createInitialDigestState,
  digestReducer,
} from "@/lib/roadmap/digest-reducer";
import type { StoredDigestSession } from "@/lib/roadmap/digest-types";

const session: StoredDigestSession = {
  v: 3,
  ownerKey: "owner-a",
  topicScope: "__all__",
  dayKey: "2026-12-16",
  startedAt: "2026-12-16T03:00:00Z",
  previousIds: [],
  queueIds: ["a"],
  index: 0,
  revealed: false,
  grade: "good",
  deferredIds: [],
  facets: { a: null },
  practice: {},
  records: {},
  pending: null,
  retry: null,
  retried: false,
  phase: "active",
};
const load = (owner = "owner-a", scope = "__all__", day = "2026-12-16") =>
  loadDigestSession(owner, scope, day);

afterEach(() => {
  vi.restoreAllMocks();
  clearDigestSession();
});

describe("digest session storage", () => {
  it("returns the session only for the same owner, topic and day", () => {
    saveDigestSession(session);
    expect(load()).toEqual(session);
    expect(load("owner-a", "ai")).toBeNull();
    expect(load()).toEqual(session);
    expect(load("owner-b")).toBeNull();
    expect(load()).toBeNull();
    saveDigestSession(session);
    expect(load("owner-a", "__all__", "2026-12-17")).toBeNull();
  });

  it.each([
    "{",
    "null",
    JSON.stringify({ ...session, v: 2 }),
    JSON.stringify({ ...session, queueIds: [1] }),
  ])("drops unreadable or older data: %s", (raw) => {
    window.sessionStorage.setItem("cgent:digest:session:v3", raw);
    expect(load()).toBeNull();
  });

  it("keeps working in memory when sessionStorage is blocked", () => {
    for (const method of ["getItem", "setItem"] as const)
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException("Blocked", "SecurityError");
      });
    saveDigestSession(session);
    expect(load()?.queueIds).toEqual(["a"]);
  });
});

describe("digestReducer guards", () => {
  it("ignores answers, grades and records that do not belong to the open card", () => {
    const home = createInitialDigestState("__all__");
    expect(digestReducer(home, { type: "reveal" })).toBe(home);
    expect(digestReducer(home, { type: "undo" })).toBe(home);
    expect(
      digestReducer(home, {
        type: "start",
        items: [],
        practice: {},
        startedAt: "",
      })
    ).toBe(home);
    expect(
      digestReducer(home, { type: "choose", lessonId: "a", option: null })
    ).toBe(home);
    expect(
      digestReducer(home, {
        type: "recorded",
        lessonId: "a",
        schedule: {
          reviewIntervalDays: 1,
          easeScore: 2,
          nextReviewAt: null,
          statusUpdatedAt: null,
          reviewFacet: null,
        },
      })
    ).toBe(home);
  });
});
