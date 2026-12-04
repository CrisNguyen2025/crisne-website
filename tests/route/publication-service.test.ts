// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  getPublicationToken,
  publish,
  resolvePublication,
  unpublish,
} from "@/lib/publication/service";
import { createPublicationToken, isPublicationTokenShape } from "@/lib/publication/token";
import { publicationPath } from "@/lib/publication/paths";

async function seedNewsItem(index: number): Promise<string> {
  const row = await prisma.newsItem.create({
    data: {
      sourceUrl: `https://example.com/post-${index}`,
      canonicalUrl: `https://example.com/post-${index}`,
      domain: "example.com",
      platform: "article",
      origin: "manual",
      title: `Bài ${index}`,
      ingestStatus: "ready",
    },
    select: { id: true },
  });
  return row.id;
}

describe("publication token", () => {
  it("creates 32-char base64url tokens that pass the shape check", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => createPublicationToken()));
    expect(tokens.size).toBe(50);
    for (const token of tokens) {
      expect(token).toHaveLength(32);
      expect(isPublicationTokenShape(token)).toBe(true);
    }
  });

  it("rejects malformed tokens", () => {
    for (const value of ["", "abc", "a".repeat(31), "a".repeat(33), `${"a".repeat(31)}/`, `${"a".repeat(31)}=`]) {
      expect(isPublicationTokenShape(value)).toBe(false);
    }
  });

  it("builds the /p/<token> path", () => {
    expect(publicationPath("abc")).toBe("/p/abc");
  });
});

describe("publication service", () => {
  beforeEach(async () => {
    await prisma.publication.deleteMany();
    await prisma.newsItem.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("publishes a News Item and resolves the token back to it", async () => {
    const id = await seedNewsItem(1);
    const token = await publish({ type: "news_item", id });

    expect(isPublicationTokenShape(token)).toBe(true);
    expect(await getPublicationToken({ type: "news_item", id })).toBe(token);
    expect(await resolvePublication(token)).toEqual({ type: "news_item", id });
  });

  it("keeps the same link when publishing twice", async () => {
    const id = await seedNewsItem(1);
    const first = await publish({ type: "news_item", id });
    const second = await publish({ type: "news_item", id });

    expect(second).toBe(first);
    expect(await prisma.publication.count()).toBe(1);
  });

  it("gives each item its own token", async () => {
    const a = await publish({ type: "news_item", id: await seedNewsItem(1) });
    const b = await publish({ type: "news_item", id: await seedNewsItem(2) });
    expect(a).not.toBe(b);
  });

  it("kills the link on unpublish and issues a new token on republish", async () => {
    const id = await seedNewsItem(1);
    const oldToken = await publish({ type: "news_item", id });

    expect(await unpublish({ type: "news_item", id })).toBe(true);
    expect(await resolvePublication(oldToken)).toBeNull();
    expect(await getPublicationToken({ type: "news_item", id })).toBeNull();
    expect(await unpublish({ type: "news_item", id })).toBe(false);

    const newToken = await publish({ type: "news_item", id });
    expect(newToken).not.toBe(oldToken);
    expect(await resolvePublication(oldToken)).toBeNull();
  });

  it("returns null for unknown or malformed tokens", async () => {
    expect(await resolvePublication(createPublicationToken())).toBeNull();
    expect(await resolvePublication("not-a-token")).toBeNull();
  });

  it("refuses to publish a News Item that does not exist", async () => {
    await expect(publish({ type: "news_item", id: "missing-id" })).rejects.toThrow();
    expect(await prisma.publication.count()).toBe(0);
  });

  it("removes the link when the News Item is deleted (onDelete: Cascade)", async () => {
    const id = await seedNewsItem(1);
    const token = await publish({ type: "news_item", id });

    await prisma.newsItem.delete({ where: { id } });

    expect(await prisma.publication.count()).toBe(0);
    expect(await resolvePublication(token)).toBeNull();
  });

  it("publishes, resolves, and revokes a Lesson target", async () => {
    const roadmap = await prisma.roadmap.create({
      data: { slug: "pub-topic", title: "Publication Topic" },
    });
    const lesson = await prisma.roadmapItem.create({
      data: { roadmapId: roadmap.id, slug: "pub-lesson", title: "Published Lesson" },
    });

    const token = await publish({ type: "lesson", id: lesson.id });
    expect(isPublicationTokenShape(token)).toBe(true);
    expect(await getPublicationToken({ type: "lesson", id: lesson.id })).toBe(token);
    expect(await resolvePublication(token)).toEqual({ type: "lesson", id: lesson.id });

    expect(await unpublish({ type: "lesson", id: lesson.id })).toBe(true);
    expect(await resolvePublication(token)).toBeNull();
    await prisma.roadmapItem.delete({ where: { id: lesson.id } });
    await prisma.roadmap.delete({ where: { id: roadmap.id } });
  });
});
