import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const prismaMock = vi.hoisted(() => ({
  ownerConnector: {
    findUnique: vi.fn(),
  },
  newsItem: {
    findMany: vi.fn(),
    createMany: vi.fn(),
  },
}));

const writeAccessMock = vi.hoisted(() => ({
  requireWriteAccess: vi.fn(),
}));

const gmailServiceMock = vi.hoisted(() => ({
  queryConnectedGmail: vi.fn(),
}));

const r2PrivateMock = vi.hoisted(() => ({
  putNewsRawText: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth/write-access", () => writeAccessMock);
vi.mock("@/lib/connectors/gmail-service", () => gmailServiceMock);
vi.mock("@/lib/r2-private", () => r2PrivateMock);

import { POST as syncGmailPost } from "@/app/api/news/gmail/sync/route";
import {
  extractCanonicalTechVersions,
  parseManifestDepVersions,
} from "@/lib/connectors/github-client";
import { isSensitiveNewsletterEmail } from "@/lib/news/gmail-newsletter-sync";
import {
  buildTechstackSourceSuggestions,
  matchNewsItemToOwnerTech,
} from "@/lib/news/techstack-watch";

describe("CB-4 & NW-3: manifest SemVer parsing & Techstack Watch", () => {
  it("parses package.json / pyproject / Cargo / go.mod dependency versions and major integers", () => {
    const pkgVersions = parseManifestDepVersions(
      "package.json",
      JSON.stringify({
        dependencies: { next: "^16.2.0", react: "19.1.0", "@types/node": "^22.0.0" },
        devDependencies: { vitest: "~4.0.1" },
      })
    );
    expect(pkgVersions).toMatchObject({ next: "^16.2.0", react: "19.1.0", vitest: "~4.0.1" });

    const pyVersions = parseManifestDepVersions(
      "pyproject.toml",
      'dependencies = ["fastapi>=0.115.0", "pydantic>=2.9.0"]'
    );
    expect(pyVersions).toMatchObject({ fastapi: ">=0.115.0", pydantic: ">=2.9.0" });

    const majors = extractCanonicalTechVersions({ ...pkgVersions, ...pyVersions });
    expect(majors).toMatchObject({
      "Next.js": 16,
      React: 19,
      Vitest: 4,
      FastAPI: 0,
      Pydantic: 2,
    });
  });

  it("suggests unfollowed github_release sources and matches NewsItems deterministically", () => {
    const suggestions = buildTechstackSourceSuggestions(
      ["Next.js", "FastAPI", "React"],
      [{ feedUrl: "https://github.com/facebook/react/releases.atom" }]
    );
    expect(suggestions.map((s) => s.repoSlug)).toEqual([
      "vercel/next.js",
      "fastapi/fastapi",
    ]);
    expect(suggestions[0].feedUrl).toBe("https://github.com/vercel/next.js/releases");

    expect(
      matchNewsItemToOwnerTech(
        {
          title: "Next.js 16.2 release notes",
          tags: [],
          canonicalUrl: "https://vercel.com/blog/nextjs-16-2",
        },
        ["React", "Next.js"]
      )
    ).toBe("Next.js");

    expect(
      matchNewsItemToOwnerTech(
        {
          title: "PostgreSQL vacuum tuning guide",
          tags: ["postgres"],
          canonicalUrl: "https://example.com/pg",
        },
        ["Next.js", "FastAPI"]
      )
    ).toBeNull();
  });
});

describe("NW-4: sensitivity filter & POST /api/news/gmail/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeAccessMock.requireWriteAccess.mockResolvedValue(null);
    prismaMock.newsItem.findMany.mockResolvedValue([]);
    prismaMock.newsItem.createMany.mockResolvedValue({ count: 1 });
    r2PrivateMock.putNewsRawText.mockImplementation(
      async (id: string) => `news-raw/${id}.txt`
    );
  });

  it("blocks OTP, 2FA, invoices, and banking alerts while allowing technical newsletters", () => {
    expect(isSensitiveNewsletterEmail("Your OTP verification code", "123456")).toBe(true);
    expect(isSensitiveNewsletterEmail("Mã xác minh đăng nhập mới", "Mã OTP của bạn")).toBe(true);
    expect(isSensitiveNewsletterEmail("Stripe Invoice #INV-991", "Receipt attached")).toBe(true);
    expect(
      isSensitiveNewsletterEmail("TLDR AI 2026-12-13", "Reasoning models & hybrid retrieval benchmarks")
    ).toBe(false);
    expect(
      isSensitiveNewsletterEmail("This Week in React #214", "React 19 compiler updates")
    ).toBe(false);
  });

  it("blocks Visitors with 401 and fails closed when newsletterEnabled is false", async () => {
    writeAccessMock.requireWriteAccess.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })
    );
    const visitorRes = await syncGmailPost(
      new NextRequest("http://localhost/api/news/gmail/sync", { method: "POST" })
    );
    expect(visitorRes.status).toBe(401);

    prismaMock.ownerConnector.findUnique.mockResolvedValueOnce({
      status: "connected",
      configJson: JSON.stringify({ newsletterEnabled: false, newsletterSenders: ["news@tldr.tech"] }),
    });
    const disabledRes = await syncGmailPost(
      new NextRequest("http://localhost/api/news/gmail/sync", {
        method: "POST",
        body: JSON.stringify({ maxItems: 5 }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(disabledRes.status).toBe(400);
    expect(gmailServiceMock.queryConnectedGmail).not.toHaveBeenCalled();
  });

  it("syncs safe Gmail newsletters with origin=gmail, PII masking, R2 upload, and skips OTP/duplicates", async () => {
    prismaMock.ownerConnector.findUnique.mockResolvedValueOnce({
      status: "connected",
      configJson: JSON.stringify({
        newsletterEnabled: true,
        newsletterSenders: ["tldrnewsletter.com"],
        newsletterLabelIds: ["Label_News"],
      }),
    });
    gmailServiceMock.queryConnectedGmail.mockResolvedValueOnce({
      accountEmail: "owner@example.com",
      messages: [
        {
          id: "msg-otp",
          subject: "Your 2FA verification code",
          from: "security@service.com",
          date: "2026-12-13T08:00:00Z",
          snippet: "Use 442211",
          body: "OTP code 442211",
        },
        {
          id: "msg-dup",
          subject: "Already synced issue",
          from: "TLDR AI <dan@tldrnewsletter.com>",
          date: "2026-12-12T08:00:00Z",
          snippet: "Old digest",
          body: "Old body",
        },
        {
          id: "msg-ok",
          subject: "TLDR AI Weekly",
          from: "TLDR AI <dan@tldrnewsletter.com>",
          date: "2026-12-13T09:00:00Z",
          snippet: "Contact me@example.com for Next.js 16 benchmarks",
          body: "Full newsletter sent to me@example.com covering Next.js 16 and Hybrid RAG.",
        },
      ],
    });
    prismaMock.newsItem.findMany
      .mockResolvedValueOnce([{ canonicalUrl: "gmail://message/msg-dup" }])
      .mockResolvedValueOnce([]);

    const res = await syncGmailPost(
      new NextRequest("http://localhost/api/news/gmail/sync", {
        method: "POST",
        body: JSON.stringify({ maxItems: 5 }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      syncedCount: 1,
      skippedDuplicateCount: 1,
      skippedSensitiveCount: 1,
    });
    expect(prismaMock.newsItem.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          origin: "gmail",
          canonicalUrl: "gmail://message/msg-ok",
          domain: "tldrnewsletter.com",
          ingestStatus: "ready",
        }),
      ],
    });
    expect(r2PrivateMock.putNewsRawText).toHaveBeenCalledWith(
      expect.any(String),
      expect.not.stringContaining("me@example.com")
    );
  });
});
