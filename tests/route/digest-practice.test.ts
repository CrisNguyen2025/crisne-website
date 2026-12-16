import "../setup/isolated-test-db";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { practiceFixtures } from "../fixtures/digest-practice";
import { prisma } from "@/lib/prisma";
import { GET, PUT } from "@/app/api/v1/roadmaps/items/[id]/practice/route";
import {
  loadDigestOverview,
  reconcileDigestLessons,
} from "@/lib/roadmap/digest-queries";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth }));
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const request = () =>
  new NextRequest("https://example.org/api/v1/roadmaps/items/abc-0/practice");
function put(id: string, body: unknown) {
  return PUT(
    new NextRequest(request().url, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
    ctx(id)
  );
}
async function draft(i = 0) {
  const { id, questions } = practiceFixtures[i];
  const response = await GET(request(), ctx(id));
  expect(response.headers.get("cache-control")).toContain("no-store");
  const { sourceHash, revision } = await response.json();
  return {
    schemaVersion: 1,
    questions,
    sourceHash,
    expectedRevision: revision,
    confirmReviewed: true,
  };
}
beforeEach(async () => {
  vi.stubEnv("AUTH_OWNER_EMAILS", "owner@example.org");
  auth.mockResolvedValue({ user: { email: "owner@example.org" } });
  await prisma.roadmap.deleteMany();
  await prisma.roadmap.create({
    data: {
      title: "Examples",
      slug: "examples",
      items: {
        create: practiceFixtures.map(({ id, title, content }) => ({
          id,
          title,
          content,
          slug: id,
          status: "known",
        })),
      },
    },
  });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});
it("rejects a visitor before reading or writing questions", async () => {
  auth.mockResolvedValue(null);
  expect((await GET(request(), ctx("abc-0"))).status).toBe(401);
  expect((await put("abc-0", {})).status).toBe(401);
});
it("requires approval, evidence and exactly one valid answer", async () => {
  const payload = await draft();
  expect(
    (await put("abc-0", { ...payload, confirmReviewed: false })).status
  ).toBe(400);
  const question = payload.questions[1];
  for (const changes of [
    { evidence: { quote: "Nội dung khác bài gốc." } },
    { correctOptionId: "unknown" },
    { options: [question.options[0], question.options[0]] },
    { options: question.options.map((o) => ({ ...o, reason: undefined })) },
  ]) {
    expect(
      (
        await put("abc-0", {
          ...payload,
          questions: [{ ...question, ...changes }],
        })
      ).status
    ).toBe(422);
  }
  expect(await prisma.lessonPracticeSet.count()).toBe(0);
});
it("rejects competing drafts, retries safely and expires only on content edits", async () => {
  const payload = await draft();
  const id = "abc-0";
  expect(await (await put(id, payload)).json()).toEqual({
    revision: 1,
    changed: true,
  });
  expect(await (await put(id, payload)).json()).toEqual({
    revision: 1,
    changed: false,
  });
  expect(
    (await put(id, { ...payload, questions: payload.questions.slice(0, 1) }))
      .status
  ).toBe(409);
  await prisma.roadmapItem.update({ where: { id }, data: { easeScore: 2 } });
  const read = () => reconcileDigestLessons({ ids: [id], pins: { [id]: "b" } });
  expect((await read()).items[0].practice?.question.id).toBe("b");
  await prisma.roadmapItem.update({ where: { id }, data: { title: "Edited" } });
  expect((await read()).items[0].practice).toBeUndefined();
  expect((await put(id, payload)).status).toBe(409);
  await prisma.roadmapItem.delete({ where: { id } });
  expect(await prisma.lessonPracticeSet.count()).toBe(0);
});
it("uses one batched query for 3 Lessons, provides A/B/C and falls back on failure", async () => {
  for (const [i, lesson] of practiceFixtures.entries())
    expect((await put(lesson.id, await draft(i))).status).toBe(200);
  const spy = vi.spyOn(prisma.lessonPracticeSet, "findMany");
  const load = async () => {
    const overview = await loadDigestOverview();
    if (overview.kind !== "ready") throw new Error("missing overview");
    return overview.reviewItems.map((i) => i.practice?.question.kind);
  };
  expect((await load()).sort()).toEqual([
    "comparison",
    "scenario",
    "true_false",
  ]);
  expect(spy).toHaveBeenCalledTimes(1);
  spy.mockRejectedValueOnce(new Error("table missing"));
  expect(await load()).toEqual([undefined, undefined, undefined]);
  spy.mockRestore();
});

it("asks only a question that belongs to the facet being reviewed", async () => {
  const { id, questions } = practiceFixtures[0];
  const { quote } = questions[0].evidence;
  await prisma.roadmapItem.update({
    where: { id },
    data: {
      content: `<h2>Tổng quan</h2><p>Phần mở đầu đủ dài để dùng làm đáp án.</p><h2>Cơ chế</h2><p>${quote}</p>`,
    },
  });
  expect((await put(id, await draft())).status).toBe(200);
  const ask = async (facet: string) =>
    (await reconcileDigestLessons({ ids: [id], facets: { [id]: facet } }))
      .items[0];
  expect((await ask("overview")).practice).toBeUndefined();
  expect((await ask("mechanism")).practice?.question.evidence.quote).toBe(quote);
});
