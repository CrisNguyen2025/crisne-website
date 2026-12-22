// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { DELETE as topicDelete, POST as topicPost } from "@/app/api/v1/roadmaps/[slug]/publication/route";
import {
  DELETE as sectionDelete,
  POST as sectionPost,
} from "@/app/api/v1/roadmaps/[slug]/sections/publication/route";
import { GET as resolveGet } from "@/app/api/v1/publications/[token]/route";
import PublicationPage from "@/app/(publication)/p/[token]/page";
import PublicationLessonPage from "@/app/(publication)/p/[token]/l/[slug]/page";
import { GET as markdownGet } from "@/app/(publication)/p/[token]/markdown/route";
import { GET as lessonMarkdownGet } from "@/app/(publication)/p/[token]/l/[slug]/markdown/route";
import { getCollectionShare, getTopicPublicationTokens } from "@/lib/publication/topic-tokens";
import { sectionsInOrder } from "@/lib/roadmap/sections";

const api = (path: string, method: "GET" | "POST" | "DELETE") =>
  new NextRequest(`http://localhost${path}`, { method });
const slugContext = (slug: string) => ({ params: Promise.resolve({ slug }) });
const tokenProps = (token: string) => ({ params: Promise.resolve({ token }) });
const lessonProps = (token: string, slug: string) => ({ params: Promise.resolve({ token, slug }) });

const publishTopic = async (slug: string) =>
  ((await (await topicPost(api(`/x`, "POST"), slugContext(slug))).json()) as { token: string }).token;
const publishSection = async (slug: string, section: string) =>
  sectionPost(api(`/x?section=${encodeURIComponent(section)}`, "POST"), slugContext(slug));

const lessonMarkdown = (token: string, slug: string) =>
  lessonMarkdownGet(new Request("http://localhost/x"), lessonProps(token, slug));
const outlineMarkdown = async (token: string) =>
  (await markdownGet(new Request("http://localhost/x"), tokenProps(token))).text();

async function addLesson(roadmapId: string, slug: string, section: string | null, order: number, content?: string) {
  return prisma.roadmapItem.create({
    data: {
      roadmapId,
      slug,
      title: `Tiêu đề ${slug}`,
      section,
      order,
      content: content ?? `<p>Nội dung ${slug}</p>`,
      status: "learning",
    },
  });
}

async function seedTopic(slug: string) {
  const topic = await prisma.roadmap.create({ data: { slug, title: `Topic ${slug}` } });
  await addLesson(topic.id, `${slug}-a`, "Alpha", 1);
  await addLesson(topic.id, `${slug}-b`, "Beta", 2);
  await addLesson(topic.id, `${slug}-draft`, "Beta", 3, "");
  return topic;
}

async function cleanTables() {
  await prisma.publication.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmapSection.deleteMany();
  await prisma.roadmap.deleteMany();
}

describe("Topic and Section Publication (ADR-0037)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await cleanTables();
  });

  afterAll(async () => {
    await cleanTables();
    await prisma.$disconnect();
  });

  it("rejects non-Owner callers before touching data", async () => {
    await seedTopic("t1");
    writeAccess.requireWriteAccess.mockResolvedValue(new Response("Unauthorized", { status: 401 }));

    const responses = await Promise.all([
      topicPost(api("/x", "POST"), slugContext("t1")),
      topicDelete(api("/x", "DELETE"), slugContext("t1")),
      publishSection("t1", "Beta"),
      sectionDelete(api("/x?section=Beta", "DELETE"), slugContext("t1")),
    ]);

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401]);
    expect(await prisma.publication.count()).toBe(0);
    expect(await prisma.roadmapSection.count()).toBe(0);
  });

  it("lists readable Lessons of the Topic, including ones added later", async () => {
    const topic = await seedTopic("t1");
    const token = await publishTopic("t1");

    const before = await outlineMarkdown(token);
    expect(before).toContain("# Topic t1");
    expect(before).toContain(`/p/${token}/l/t1-a.md`);
    expect(before).not.toContain("t1-draft");

    await addLesson(topic.id, "t1-later", null, 4);
    expect(await outlineMarkdown(token)).toContain("t1-later");

    const html = renderToStaticMarkup(await PublicationPage(tokenProps(token)));
    expect(html).toContain(`/p/${token}/l/t1-a`);
    expect(html).toContain("3 bài");
    expect(html).not.toContain("learning");
  });

  it("opens only Lessons inside the link's scope", async () => {
    await seedTopic("t1");
    await seedTopic("t2");
    const topicToken = await publishTopic("t1");
    const sectionToken = ((await (await publishSection("t2", "beta ")).json()) as { token: string }).token;

    expect((await lessonMarkdown(topicToken, "t1-a")).status).toBe(200);
    expect((await lessonMarkdown(sectionToken, "t2-b")).status).toBe(200);

    const outside = await Promise.all([
      lessonMarkdown(topicToken, "t2-a"), // another Topic
      lessonMarkdown(topicToken, "t1-draft"), // no content
      lessonMarkdown(sectionToken, "t2-a"), // same Topic, another Section
    ]);
    expect(outside.map((res) => res.status)).toEqual([404, 404, 404]);
    await expect(PublicationLessonPage(lessonProps(topicToken, "t2-a"))).rejects.toThrow();

    const outline = await outlineMarkdown(sectionToken);
    expect(outline).toContain("# Beta");
    expect(outline).not.toContain("t2-a.md");
  });

  it("creates missing Section rows without changing the order shown", async () => {
    const topic = await seedTopic("t1");
    await addLesson(topic.id, "t1-c", "Gamma", 4);
    const items = await prisma.roadmapItem.findMany({ orderBy: { order: "asc" } });
    const before = sectionsInOrder(items);

    expect((await publishSection("t1", "Gamma")).status).toBe(200);

    const rows = await prisma.roadmapSection.findMany({ orderBy: { order: "asc" } });
    expect(sectionsInOrder(items, rows)).toEqual(before);
    expect((await publishSection("t1", "Không có")).status).toBe(404);
  });

  it("resolves a link back to its Lessons for the Owner's agent", async () => {
    await seedTopic("t1");
    const token = await publishTopic("t1");
    const context = { params: Promise.resolve({ token }) };

    const outline = (await (await resolveGet(api("/x", "GET"), context)).json()) as {
      type: string;
      lessons: { slug: string }[];
    };
    expect(outline.type).toBe("topic");
    expect(outline.lessons.map((lesson) => lesson.slug)).toEqual(["t1-a", "t1-b"]);

    const lesson = await resolveGet(api("/x?lesson=t1-b", "GET"), context);
    expect(((await lesson.json()) as { type: string }).type).toBe("lesson");
    expect((await resolveGet(api("/x?lesson=t1-draft", "GET"), context)).status).toBe(404);
  });

  it("tells the Owner which wider link shares a Lesson, and revoking kills the link", async () => {
    const topic = await seedTopic("t1");
    const sectionToken = ((await (await publishSection("t1", "Beta")).json()) as { token: string }).token;
    expect(await getCollectionShare({ roadmapId: topic.id, section: "Beta" })).toBe("section");
    expect(await getCollectionShare({ roadmapId: topic.id, section: "Alpha" })).toBeNull();

    const topicToken = await publishTopic("t1");
    expect(await getCollectionShare({ roadmapId: topic.id, section: "Alpha" })).toBe("topic");
    expect(await getTopicPublicationTokens(topic.id)).toEqual({
      topic: topicToken,
      sections: { beta: sectionToken },
    });

    await topicDelete(api("/x", "DELETE"), slugContext("t1"));
    await sectionDelete(api("/x?section=Beta", "DELETE"), slugContext("t1"));
    expect(await prisma.publication.count()).toBe(0);
    expect((await lessonMarkdown(topicToken, "t1-a")).status).toBe(404);
    expect((await lessonMarkdown(sectionToken, "t1-b")).status).toBe(404);
  });

  it("drops the link when its Section or Topic is deleted", async () => {
    await seedTopic("t1");
    await publishTopic("t1");
    await publishSection("t1", "Beta");

    await prisma.roadmapSection.deleteMany({ where: { title: "Beta" } });
    expect(await prisma.publication.count()).toBe(1);
    await prisma.roadmap.deleteMany();
    expect(await prisma.publication.count()).toBe(0);
  });
});
