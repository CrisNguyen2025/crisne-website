// Must stay the first import: gives this file its own SQLite DB before @/lib/prisma loads
import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import {
  DELETE as publicationDelete,
  POST as publicationPost,
} from "@/app/api/news/[id]/publication/route";
import PublicationPage, { generateMetadata } from "@/app/(publication)/p/[token]/page";
import { loadPublicNewsItem } from "@/lib/publication/news-item-adapter";
import { publish } from "@/lib/publication/service";
import { queryNewsFeed } from "@/lib/news/queries";

const OWNER_ONLY_NOTE = "ghi-chu-rieng-cua-owner";
const OWNER_ONLY_TAG = "tag-rieng-cua-owner";

const request = (id: string, method: "POST" | "DELETE") =>
  new NextRequest(`http://localhost/api/news/${id}/publication`, { method });
const idContext = (id: string) => ({ params: Promise.resolve({ id }) });
const tokenProps = (token: string) => ({ params: Promise.resolve({ token }) });

async function seedNewsItem(
  overrides: Partial<{ ingestStatus: string; reviewStatus: string; canonicalUrl: string }> = {}
): Promise<string> {
  const canonicalUrl = overrides.canonicalUrl ?? `https://example.com/post-${crypto.randomUUID()}`;
  const row = await prisma.newsItem.create({
    data: {
      sourceUrl: canonicalUrl,
      canonicalUrl,
      domain: "example.com",
      platform: "article",
      origin: "manual",
      title: "Bài viết công khai",
      author: "Tác giả A",
      tldr: "Tóm tắt ngắn",
      takeaways: JSON.stringify(["Ý **một**", "Ý hai"]),
      tags: JSON.stringify([OWNER_ONLY_TAG]),
      personalNote: OWNER_ONLY_NOTE,
      publishedAt: new Date("2026-10-06T00:00:00.000Z"),
      ingestStatus: overrides.ingestStatus ?? "ready",
      reviewStatus: overrides.reviewStatus ?? "published",
    },
    select: { id: true },
  });
  return row.id;
}

describe("Publication API, page and feed (ADR-0022)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await prisma.publication.deleteMany();
    await prisma.newsItem.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects non-Owner callers before touching data", async () => {
    writeAccess.requireWriteAccess.mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const id = await seedNewsItem();

    const [postRes, deleteRes] = await Promise.all([
      publicationPost(request(id, "POST"), idContext(id)),
      publicationDelete(request(id, "DELETE"), idContext(id)),
    ]);

    expect(postRes.status).toBe(401);
    expect(deleteRes.status).toBe(401);
    expect(await prisma.publication.count()).toBe(0);
  });

  it("returns 404 when publishing a missing News Item", async () => {
    const res = await publicationPost(request("missing", "POST"), idContext("missing"));
    expect(res.status).toBe(404);
  });

  it("publishes idempotently and revokes with DELETE", async () => {
    const id = await seedNewsItem();

    const first = await publicationPost(request(id, "POST"), idContext(id));
    expect(first.status).toBe(200);
    const body = (await first.json()) as { token: string; path: string };
    expect(body.path).toBe(`/p/${body.token}`);

    const again = (await (await publicationPost(request(id, "POST"), idContext(id))).json()) as {
      token: string;
    };
    expect(again.token).toBe(body.token);

    const revoked = await publicationDelete(request(id, "DELETE"), idContext(id));
    expect(revoked.status).toBe(204);
    expect(await prisma.publication.count()).toBe(0);

    const revokedAgain = await publicationDelete(request(id, "DELETE"), idContext(id));
    expect(revokedAgain.status).toBe(204);
  });

  it("renders only allowlisted fields on /p/<token>", async () => {
    const id = await seedNewsItem();
    const token = await publish({ type: "news_item", id });

    const html = renderToStaticMarkup(await PublicationPage(tokenProps(token)));

    expect(html).toContain("Bài viết công khai");
    expect(html).toContain("Tóm tắt ngắn");
    expect(html).toContain("example.com · Tác giả A · 06/10/2026");
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain(OWNER_ONLY_NOTE);
    expect(html).not.toContain(OWNER_ONLY_TAG);

    const metadata = await generateMetadata(tokenProps(token));
    expect(metadata.title).toBe("Bài viết công khai");
    expect(metadata.description).toBe("Tóm tắt ngắn");
  });

  it("answers 404 for unknown, malformed and revoked tokens", async () => {
    const id = await seedNewsItem();
    const token = await publish({ type: "news_item", id });
    await publicationDelete(request(id, "DELETE"), idContext(id));

    for (const value of [token, "not-a-token", "A".repeat(32)]) {
      await expect(PublicationPage(tokenProps(value))).rejects.toThrow();
    }
  });

  it("hides dismissed or not yet ingested items behind the same 404", async () => {
    const dismissedId = await seedNewsItem({ reviewStatus: "dismissed" });
    const queuedId = await seedNewsItem({ ingestStatus: "queued" });
    const partialId = await seedNewsItem({ ingestStatus: "partial" });

    expect(await loadPublicNewsItem(dismissedId)).toBeNull();
    expect(await loadPublicNewsItem(queuedId)).toBeNull();
    expect(await loadPublicNewsItem(partialId)).not.toBeNull();

    const dismissedToken = await publish({ type: "news_item", id: dismissedId });
    await expect(PublicationPage(tokenProps(dismissedToken))).rejects.toThrow();
  });

  it("drops non-http source links from the public view", async () => {
    const id = await seedNewsItem({ canonicalUrl: "javascript:alert(1)" });
    const item = await loadPublicNewsItem(id);
    expect(item?.sourceHref).toBeNull();
  });

  it("attaches publicationToken to feed items for the Owner reader", async () => {
    const publishedId = await seedNewsItem();
    const plainId = await seedNewsItem();
    const token = await publish({ type: "news_item", id: publishedId });

    const { items } = await queryNewsFeed({ view: "all" });
    const byId = new Map(items.map((item) => [item.id, item.publicationToken]));

    expect(byId.get(publishedId)).toBe(token);
    expect(byId.get(plainId)).toBeNull();
  });

  it("allows only whyItMatters and caveats from summaryMeta on /p/<token> (ADR-0022)", async () => {
    const canonicalUrl = `https://example.com/post-${crypto.randomUUID()}`;
    const row = await prisma.newsItem.create({
      data: {
        sourceUrl: canonicalUrl,
        canonicalUrl,
        domain: "example.com",
        platform: "article",
        origin: "manual",
        title: "Bài phân tích Prompt Caching",
        tldr: "Tóm tắt ngắn gọn về Prompt Caching.",
        takeaways: JSON.stringify(["Giữ ổn định prefix giữa các lượt gọi."]),
        summaryMeta: JSON.stringify({
          whyItMatters: "Giảm 60% chi phí token trong vòng lặp agent.",
          caveats: ["Không chèn timestamp động vào đầu system prompt."],
          codeOrCommands: [{ label: "CLI", language: "bash", code: "SECRET_SNIPPET_NOT_PUBLIC" }],
          signalLevel: "high",
          preset: "deep_technical",
        }),
        tags: JSON.stringify([OWNER_ONLY_TAG]),
        personalNote: OWNER_ONLY_NOTE,
        ingestStatus: "ready",
        reviewStatus: "published",
      },
      select: { id: true },
    });

    const dto = await loadPublicNewsItem(row.id);
    expect(dto).not.toBeNull();
    expect(dto?.whyItMatters).toBe("Giảm 60% chi phí token trong vòng lặp agent.");
    expect(dto?.caveats).toEqual(["Không chèn timestamp động vào đầu system prompt."]);
    expect(Object.keys(dto ?? {}).sort()).toEqual([
      "author",
      "caveats",
      "domain",
      "publishedAt",
      "sourceHref",
      "takeaways",
      "thumbnailUrl",
      "title",
      "tldr",
      "whyItMatters",
    ]);

    const token = await publish({ type: "news_item", id: row.id });
    const html = renderToStaticMarkup(await PublicationPage(tokenProps(token)));
    expect(html).toContain("Giảm 60% chi phí token trong vòng lặp agent.");
    expect(html).toContain("Không chèn timestamp động vào đầu system prompt.");
    expect(html).not.toContain("SECRET_SNIPPET_NOT_PUBLIC");
    expect(html).not.toContain("deep_technical");
    expect(html).not.toContain("Tín hiệu cao");
    expect(html).not.toContain(OWNER_ONLY_NOTE);
  });
});
