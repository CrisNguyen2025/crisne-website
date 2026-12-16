import "../setup/isolated-test-db";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  recordDigestReviewAction,
  reconcileDigestSessionAction,
  undoDigestReviewAction,
} from "@/app/digest/actions";
import { loadDigestOverview } from "@/lib/roadmap/digest-queries";
import { computeFsrsNextReview } from "@/lib/roadmap/fsrs";
import type {
  DigestReviewOutcome,
  DigestSchedule,
} from "@/lib/roadmap/digest-types";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth }));

const LONG = "<p>Đoạn văn đủ dài để dùng làm đáp án khi ôn.</p>";
const content = `<h2>Tổng quan</h2>${LONG}<h2>Cơ chế</h2>${LONG}<h2>Ví dụ</h2>${LONG}<h2>Lưu ý</h2>${LONG}`;
const EMPTY: DigestSchedule = {
  reviewIntervalDays: null,
  easeScore: null,
  nextReviewAt: null,
  statusUpdatedAt: null,
  reviewFacet: null,
};

const read = () => prisma.roadmapItem.findUniqueOrThrow({ where: { id: "a" } });
function record(
  outcome: DigestReviewOutcome,
  before: DigestSchedule = EMPTY,
  reviewedAt = new Date().toISOString(),
  facet: "overview" | "limits" = "overview"
) {
  return recordDigestReviewAction({
    lessonId: "a",
    facet,
    outcome,
    reviewedAt,
    before,
  });
}
async function okSchedule(result: ReturnType<typeof record>) {
  const res = await result;
  if (!res.ok || res.result.kind !== "ok") throw new Error(JSON.stringify(res));
  return res.result.schedule;
}

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.stubEnv("AUTH_OWNER_EMAILS", "owner@example.org");
  vi.stubEnv("DEV_OWNER_BYPASS", "false");
  auth.mockResolvedValue({ user: { email: "owner@example.org" } });
  await prisma.roadmap.deleteMany();
  await prisma.roadmap.create({
    data: {
      title: "T",
      slug: "t",
      items: {
        create: { id: "a", slug: "a", title: "A", status: "known", content },
      },
    },
  });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

it("refuses visitors before touching the database", async () => {
  auth.mockResolvedValue(null);
  const spy = vi.spyOn(prisma, "$transaction");
  expect(await record("good")).toEqual({ ok: false, unauthorized: true });
  expect(
    await undoDigestReviewAction({ lessonId: "a", before: EMPTY, after: EMPTY })
  ).toEqual({ ok: false, unauthorized: true });
  expect(spy).not.toHaveBeenCalled();
});

it.each([
  ["lapse", "overview"],
  ["hard", "mechanism"],
  ["good", "mechanism"],
  ["easy", "mechanism"],
] as const)("writes all five fields for %s", async (outcome, facet) => {
  const reviewedAt = new Date();
  await okSchedule(record(outcome, EMPTY, reviewedAt.toISOString()));
  expect(await read()).toMatchObject({
    ...computeFsrsNextReview({ outcome, now: reviewedAt }),
    statusUpdatedAt: reviewedAt,
    reviewFacet: facet,
    status: "known",
  });
});

it("does not stretch the interval when the same review is sent again", async () => {
  const at = new Date().toISOString();
  const first = await okSchedule(record("good", EMPTY, at));
  expect(await okSchedule(record("easy", EMPTY, at))).toEqual(first);
});

it("reports a conflict when another review came first", async () => {
  const other = new Date(Date.now() - 1000);
  await prisma.roadmapItem.update({
    where: { id: "a" },
    data: { reviewIntervalDays: 9, statusUpdatedAt: other },
  });
  const res = await record("good");
  expect(res).toMatchObject({ ok: true, result: { kind: "conflict" } });
  expect((await read()).reviewIntervalDays).toBe(9);
});

it("matches timestamps that Python wrote without milliseconds", async () => {
  await prisma.$executeRawUnsafe(
    `UPDATE "RoadmapItem" SET "nextReviewAt" = '2026-12-10T00:00:00+00:00', "statusUpdatedAt" = '2026-12-07T00:00:00+00:00', "reviewIntervalDays" = 3 WHERE "id" = 'a'`
  );
  const before = {
    ...EMPTY,
    reviewIntervalDays: 3,
    nextReviewAt: "2026-12-10T00:00:00.000Z",
    statusUpdatedAt: "2026-12-07T00:00:00.000Z",
  };
  expect((await okSchedule(record("good", before))).reviewIntervalDays).toBe(
    7.8
  );
});

it("rejects stale times, unknown lessons and malformed input", async () => {
  const old = new Date(Date.now() - 25 * 3600_000).toISOString();
  expect(await record("good", EMPTY, old)).toMatchObject({
    result: { kind: "invalid_time" },
  });
  expect(await record("good", EMPTY, "hôm nay")).toMatchObject({ ok: false });
  await prisma.roadmapItem.update({
    where: { id: "a" },
    data: { status: "learning" },
  });
  expect(await record("good")).toMatchObject({
    result: { kind: "unavailable" },
  });
});

it("undo restores every field including nulls, once", async () => {
  const after = await okSchedule(record("good"));
  const undo = () =>
    undoDigestReviewAction({ lessonId: "a", before: EMPTY, after });
  expect(await undo()).toMatchObject({ result: { kind: "ok" } });
  expect(await read()).toMatchObject(EMPTY);
  expect(await undo()).toMatchObject({ result: { kind: "ok" } });
});

it("undo is refused after the schedule moved on", async () => {
  const after = await okSchedule(record("good"));
  await prisma.roadmapItem.update({
    where: { id: "a" },
    data: { statusUpdatedAt: new Date(Date.now() + 1000) },
  });
  expect(
    await undoDigestReviewAction({ lessonId: "a", before: EMPTY, after })
  ).toMatchObject({ result: { kind: "conflict" } });
});

it("keeps a just-reviewed lesson in the session with the facet that was asked", async () => {
  const startedAt = new Date(Date.now() - 1000).toISOString();
  await okSchedule(record("good"));
  const load = (recordedIds: string[]) =>
    reconcileDigestSessionAction({
      ids: ["a"],
      startedAt,
      recordedIds,
      facets: { a: "overview" },
    });
  expect(await load([])).toMatchObject({ items: [], skipped: { reviewed: 1 } });
  expect(await load(["a"])).toMatchObject({
    items: [{ id: "a", prompt: { facet: "overview" } }],
  });
});

it("asks the stored facet next time and reports every known interval", async () => {
  await prisma.roadmapItem.update({
    where: { id: "a" },
    data: { reviewFacet: "practice", reviewIntervalDays: 30 },
  });
  expect(await loadDigestOverview()).toMatchObject({
    reviewItems: [{ prompt: { facet: "practice" } }],
    knownIntervals: [{ id: "a", reviewIntervalDays: 30 }],
  });
});
