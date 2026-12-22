// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { publish, unpublish } from "@/lib/publication/service";
import { createPublicationToken } from "@/lib/publication/token";
import { GET } from "@/app/(publication)/p/[token]/markdown/route";

const getMarkdown = (token: string) =>
  GET(new Request(`http://localhost/p/${token}.md`), { params: Promise.resolve({ token }) });

async function cleanTables() {
  await prisma.publication.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
  await prisma.newsItem.deleteMany();
}

describe("Publication Markdown (/p/<token>.md)", () => {
  beforeEach(cleanTables);

  afterAll(async () => {
    await cleanTables();
    await prisma.$disconnect();
  });

  it("keeps code, tables and callouts of a Lesson and drops Provenance markers", async () => {
    const roadmap = await prisma.roadmap.create({ data: { slug: "md", title: "MD" } });
    const lesson = await prisma.roadmapItem.create({
      data: {
        roadmapId: roadmap.id,
        slug: "cache",
        title: "Cache",
        content:
          '<h2>Dùng <code>use cache</code></h2><pre data-language="ts"><code>const a = 1;</code></pre>' +
          "<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>" +
          '<blockquote data-callout-type="warning"><p>Chú ý</p></blockquote>' +
          '<p>Ý gốc<span data-provenance-ref="550e8400-e29b-41d4-a716-446655440000"></span></p>',
      },
    });
    const token = await publish({ type: "lesson", id: lesson.id });

    const res = await getMarkdown(token);
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(body.startsWith("# Cache\n")).toBe(true);
    expect(body).toContain("## Dùng `use cache`");
    expect(body).toContain("```ts\nconst a = 1;\n```");
    expect(body).toContain("| A | B |\n| --- | --- |\n| 1 | 2 |");
    expect(body).toContain("> [!WARNING]\n> Chú ý");
    expect(body).not.toContain("550e8400");
  });

  it("returns only allowlisted News Item fields", async () => {
    const item = await prisma.newsItem.create({
      data: {
        sourceUrl: "https://example.com/a",
        canonicalUrl: "https://example.com/a",
        title: "Tin A",
        domain: "example.com",
        platform: "article",
        origin: "manual",
        ingestStatus: "ready",
        tldr: "Tóm tắt",
        takeaways: JSON.stringify(["Ý một"]),
        personalNote: "GHI-CHU-RIENG",
        tags: JSON.stringify(["tag-rieng"]),
      },
    });
    const token = await publish({ type: "news_item", id: item.id });

    const body = await (await getMarkdown(token)).text();

    expect(body).toContain("# Tin A");
    expect(body).toContain("> Tóm tắt");
    expect(body).toContain("- Ý một");
    expect(body).not.toContain("GHI-CHU-RIENG");
    expect(body).not.toContain("tag-rieng");
  });

  it("answers the same 404 for unknown, malformed and revoked tokens", async () => {
    const roadmap = await prisma.roadmap.create({ data: { slug: "md2", title: "MD2" } });
    const lesson = await prisma.roadmapItem.create({
      data: { roadmapId: roadmap.id, slug: "x", title: "X" },
    });
    const revoked = await publish({ type: "lesson", id: lesson.id });
    await unpublish({ type: "lesson", id: lesson.id });

    for (const token of [revoked, createPublicationToken(), "not-a-token"]) {
      const res = await getMarkdown(token);
      expect(res.status).toBe(404);
      expect(await res.text()).toBe("Not found\n");
    }
  });
});
