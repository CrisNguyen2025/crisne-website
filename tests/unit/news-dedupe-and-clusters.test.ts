import { beforeEach, describe, expect, it, vi } from "vitest";
import { groupNewsItemsByStory } from "@/components/news/news-story-clusters";
import type { NewsItemDto } from "@/lib/news/schemas";

const prismaMock = vi.hoisted(() => ({
  newsItem: {
    findMany: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import {
  extractCanonicalEntityKey,
  extractReleaseEventFingerprint,
  findPossibleTitleDuplicate,
} from "@/lib/news/dedupe";

function makeNewsItem(overrides: Partial<NewsItemDto>): NewsItemDto {
  return {
    id: "item-1",
    slug: "item-1",
    sourceUrl: "https://example.com/1",
    canonicalUrl: "https://example.com/1",
    domain: "example.com",
    platform: "article",
    origin: "cron",
    sourceId: null,
    title: "Default title",
    author: null,
    thumbnailUrl: null,
    tldr: null,
    takeaways: [],
    summaryMeta: null,
    tags: [],
    readState: "unread",
    reviewStatus: "published",
    isSaved: false,
    dismissedAt: null,
    archivedAt: null,
    personalNote: null,
    ingestStatus: "ready",
    extractionMethod: "article",
    extractionError: null,
    compactSummary: null,
    possibleDuplicateOfId: null,
    publishedAt: null,
    createdAt: "2026-12-13T08:00:00Z",
    updatedAt: "2026-12-13T08:00:00Z",
    ...overrides,
  };
}

describe("NW-2: release tag entity keys, 0-LLM event fingerprints, and story clusters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.newsItem.findMany.mockResolvedValue([]);
  });

  it("extracts canonicalEntityKey for GitHub release tags, TikTok, X, crates.io, and pkg.go.dev", () => {
    expect(
      extractCanonicalEntityKey(
        "https://github.com/vercel/next.js/releases/tag/v16.2.0"
      )
    ).toBe("github:vercel/next.js@16.2.0");
    expect(
      extractCanonicalEntityKey("https://www.tiktok.com/@devvn/video/74451234567890")
    ).toBe("tiktok:74451234567890");
    expect(
      extractCanonicalEntityKey("https://x.com/nextjs/status/1899999999999")
    ).toBe("x:1899999999999");
    expect(extractCanonicalEntityKey("https://crates.io/crates/serde")).toBe(
      "crates:serde"
    );
    expect(
      extractCanonicalEntityKey("https://pkg.go.dev/github.com/gin-gonic/gin@v1.10.0")
    ).toBe("gopkg:github.com/gin-gonic/gin");
  });

  it("matches multilingual release articles via extractReleaseEventFingerprint and skips non-versioned articles", () => {
    expect(
      extractReleaseEventFingerprint("Next.js 16.2.0 released")
    ).toBe("nextjs@16.2");
    expect(
      extractReleaseEventFingerprint("Đánh giá chi tiết Next.js 16.2 mới ra mắt")
    ).toBe("nextjs@16.2");
    expect(
      extractReleaseEventFingerprint(
        "Release notes",
        "https://github.com/vercel/next.js/releases/tag/v16.2.0"
      )
    ).toBe("nextjs@16.2");
    expect(
      extractReleaseEventFingerprint("OpenAI ra mắt mô hình mới năm 2026")
    ).toBeNull();
  });

  it("links cross-language release items in findPossibleTitleDuplicate", async () => {
    prismaMock.newsItem.findMany.mockResolvedValueOnce([
      {
        id: "en-release",
        title: "Next.js 16.2.0 released",
        canonicalUrl: "https://github.com/vercel/next.js/releases/tag/v16.2.0",
        normalizedTitle: "next js 16 2 0 released",
      },
    ]);

    const matchedId = await findPossibleTitleDuplicate({
      excludeId: "vi-video",
      title: "Đánh giá chi tiết Next.js 16.2 mới ra mắt",
      canonicalUrl: "https://www.youtube.com/watch?v=abc123",
    });

    expect(matchedId).toBe("en-release");
  });

  it("groups story clusters cleanly by possibleDuplicateOfId and release fingerprint while preserving primary order", () => {
    const primaryRelease = makeNewsItem({
      id: "n-1",
      title: "Next.js 16.2.0 released",
      canonicalUrl: "https://github.com/vercel/next.js/releases/tag/v16.2.0",
    });
    const standalone = makeNewsItem({
      id: "n-2",
      title: "PostgreSQL indexing deep dive",
      canonicalUrl: "https://example.com/pg-index",
    });
    const viAnalysis = makeNewsItem({
      id: "n-3",
      title: "Đánh giá chi tiết Next.js 16.2 mới ra mắt",
      canonicalUrl: "https://youtube.com/watch?v=xyz",
      possibleDuplicateOfId: "n-1",
    });
    const thirdPerspective = makeNewsItem({
      id: "n-4",
      title: "What is new in Next.js 16.2",
      canonicalUrl: "https://blog.example.com/next-16-2",
    });

    const clusters = groupNewsItemsByStory([
      primaryRelease,
      standalone,
      viAnalysis,
      thirdPerspective,
    ]);

    expect(clusters).toHaveLength(2);
    expect(clusters[0].primary.id).toBe("n-1");
    expect(clusters[0].related.map((r) => r.id)).toEqual(["n-3", "n-4"]);
    expect(clusters[1].primary.id).toBe("n-2");
    expect(clusters[1].related).toEqual([]);
  });
});
