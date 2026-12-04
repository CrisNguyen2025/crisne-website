import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseJsonStringArray, parseNewsSummaryMeta } from "@/lib/news/schemas";

/**
 * Read-only view of a News Item behind a Publication link (ADR-0022). Selects an explicit allowlist so
 * Owner-only data (personalNote, tags, News Source, review/read state, Provenance) never reaches the page.
 */
export interface PublicNewsItemDto {
  title: string;
  /** Original article link; null unless it is a plain http(s) URL. */
  sourceHref: string | null;
  domain: string;
  author: string | null;
  thumbnailUrl: string | null;
  tldr: string | null;
  takeaways: string[];
  whyItMatters: string | null;
  caveats: string[];
  publishedAt: string | null;
}

const PUBLIC_NEWS_ITEM_SELECT = {
  title: true,
  canonicalUrl: true,
  domain: true,
  author: true,
  thumbnailUrl: true,
  tldr: true,
  takeaways: true,
  summaryMeta: true,
  publishedAt: true,
} satisfies Prisma.NewsItemSelect;

/** Only items with a usable summary and not dismissed are shown; anything else reads as 404. */
const PUBLIC_NEWS_ITEM_WHERE = {
  ingestStatus: { in: ["ready", "partial"] },
  reviewStatus: { not: "dismissed" },
} satisfies Prisma.NewsItemWhereInput;

function toSafeHttpHref(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function loadPublicNewsItem(id: string): Promise<PublicNewsItemDto | null> {
  const row = await prisma.newsItem.findFirst({
    where: { id, ...PUBLIC_NEWS_ITEM_WHERE },
    select: PUBLIC_NEWS_ITEM_SELECT,
  });
  if (!row) return null;
  const meta = parseNewsSummaryMeta(row.summaryMeta);
  return {
    title: row.title,
    sourceHref: toSafeHttpHref(row.canonicalUrl),
    domain: row.domain,
    author: row.author,
    thumbnailUrl: row.thumbnailUrl,
    tldr: row.tldr,
    takeaways: parseJsonStringArray(row.takeaways),
    whyItMatters: meta?.whyItMatters ?? null,
    caveats: meta?.caveats ?? [],
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
  };
}
