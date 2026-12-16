// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const prismaMock = vi.hoisted(() => ({
  roadmap: { findUnique: vi.fn() },
  roadmapSection: { findMany: vi.fn() },
  roadmapItem: { count: vi.fn(), findMany: vi.fn() },
  newsItem: { count: vi.fn() },
  knowledgeProvenance: { findMany: vi.fn() },
  knowledgeRelation: { findMany: vi.fn(), count: vi.fn() },
}));

const writeAccessMock = vi.hoisted(() => ({
  hasWriteAccess: vi.fn(),
  requireWriteAccess: vi.fn(),
}));

const resolveRoadmapMock = vi.hoisted(() => ({
  findTopic: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth/write-access", () => writeAccessMock);
vi.mock("@/lib/roadmap/resolveRoadmap", () => resolveRoadmapMock);
vi.mock("@/hooks/use-can-write", () => ({
  useCanWrite: (initial?: boolean) => Boolean(initial),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
    transitionTypes?: string[];
  }) => {
    const linkProps = { ...rest };
    delete linkProps.prefetch;
    delete linkProps.transitionTypes;
    return (
      <a href={href} {...linkProps}>
        {children}
      </a>
    );
  },
}));

vi.mock("@/components/theme-toggle", () => ({
  ThemeToggle: ({ className }: { className?: string }) => (
    <button type="button" className={className} aria-label="Toggle theme" />
  ),
}));

vi.mock("@/components/design-menu", () => ({
  DesignMenu: () => <div data-testid="design-menu" />,
}));

import { GET as getTopicBySlug } from "@/app/api/v1/roadmaps/[slug]/route";
import { PublicationHome } from "@/components/roadmap/PublicationHome";
import { loadOwnerActionSignals } from "@/lib/roadmap/owner-signals";
import {
  computeLessonContentMetrics,
  loadTopicEditorialHealth,
} from "@/lib/roadmap/editorial-health";

const ACTIVE_UUID = "123e4567-e89b-42d3-a456-426614174000";
const ORPHAN_UUID = "223e4567-e89b-42d3-a456-426614174999";

describe("KH-4: editorial health metrics & Owner isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.roadmapSection.findMany.mockResolvedValue([]);
    prismaMock.knowledgeProvenance.findMany.mockResolvedValue([]);
    prismaMock.knowledgeRelation.findMany.mockResolvedValue([]);
  });

  it("computes wordCount, h2Count, oversizedParagraphs (>900 chars), orphanProvenanceCount, activeContradictions, daysSinceUpdated", async () => {
    const longParagraph = "word ".repeat(220).trim();
    const html = [
      "<h2>Giới thiệu</h2>",
      `<p>Ý có dẫn chứng.<span data-provenance-ref="${ACTIVE_UUID}"></span></p>`,
      "<h2>Chi tiết dài</h2>",
      `<p>${longParagraph}</p>`,
    ].join("");

    const metrics = computeLessonContentMetrics(html);
    expect(metrics.h2Count).toBe(2);
    expect(metrics.oversizedParagraphs).toBe(1);
    expect(metrics.wordCount).toBeGreaterThan(220);
    expect(Array.from(metrics.activeClaimKeys)).toEqual([ACTIVE_UUID]);

    prismaMock.knowledgeProvenance.findMany.mockResolvedValueOnce([
      { lessonId: "lesson-1", claimRefKey: ACTIVE_UUID },
      { lessonId: "lesson-1", claimRefKey: ORPHAN_UUID },
    ]);
    prismaMock.knowledgeRelation.findMany.mockResolvedValueOnce([
      { fromLessonId: "lesson-1", toLessonId: "lesson-2" },
    ]);

    const now = new Date("2026-12-13T12:00:00Z");
    const healthMap = await loadTopicEditorialHealth(
      [
        {
          id: "lesson-1",
          content: html,
          updatedAt: new Date("2026-12-08T12:00:00Z"),
        },
      ],
      now
    );

    expect(healthMap.get("lesson-1")).toEqual({
      wordCount: metrics.wordCount,
      h2Count: 2,
      oversizedParagraphs: 1,
      provenanceCount: 2,
      orphanProvenanceCount: 1,
      activeContradictions: 1,
      daysSinceUpdated: 5,
    });
  });

  it("returns editorialHealth only to Owner and excludes it (plus status) from Visitor", async () => {
    const longParagraph = "a".repeat(950);
    resolveRoadmapMock.findTopic.mockResolvedValue({ id: "topic-1", slug: "ai" });
    prismaMock.roadmap.findUnique.mockResolvedValue({
      id: "topic-1",
      slug: "ai",
      title: "AI",
      description: null,
      icon: null,
      order: 1,
      isLocked: false,
      items: [
        {
          id: "l-1",
          slug: "hybrid-rag",
          title: "Hybrid RAG",
          description: "Notes",
          section: "Core",
          order: 1,
          content: `<h2>RAG</h2><p>${longParagraph}</p>`,
          status: "learning",
          statusUpdatedAt: new Date("2026-12-10T00:00:00Z"),
          reviewIntervalDays: null,
          nextReviewAt: null,
          easeScore: null,
          createdAt: new Date("2026-12-01T00:00:00Z"),
          updatedAt: new Date("2026-12-10T00:00:00Z"),
        },
      ],
    });

    writeAccessMock.hasWriteAccess.mockResolvedValueOnce(true);
    const ownerRes = await getTopicBySlug(
      new NextRequest(
        "http://localhost/api/v1/roadmaps/ai?mode=outline&includeEditorialHealth=true"
      ),
      { params: Promise.resolve({ slug: "ai" }) }
    );
    expect(ownerRes.status).toBe(200);
    const ownerBody = await ownerRes.json();
    expect(ownerBody.items[0].status).toBe("learning");
    expect(ownerBody.items[0].editorialHealth).toMatchObject({
      h2Count: 1,
      oversizedParagraphs: 1,
    });

    writeAccessMock.hasWriteAccess.mockResolvedValueOnce(false);
    const visitorRes = await getTopicBySlug(
      new NextRequest(
        "http://localhost/api/v1/roadmaps/ai?mode=outline&includeEditorialHealth=true"
      ),
      { params: Promise.resolve({ slug: "ai" }) }
    );
    expect(visitorRes.status).toBe(200);
    const visitorBody = await visitorRes.json();
    expect(visitorBody.items[0].status).toBeUndefined();
    expect(visitorBody.items[0].editorialHealth).toBeUndefined();
    expect(prismaMock.knowledgeProvenance.findMany).toHaveBeenCalledTimes(1);
  });
});

describe("PublicationHome overview cards", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders prominent News card with direct inbox and saved links and omits the removed daily action strip", () => {
    render(
      <PublicationHome
        topics={[
          {
            id: "t-1",
            slug: "ai",
            title: "AI",
            description: "Architecture",
            lessonCount: 4,
            order: 1,
            sectionNames: ["Core"],
            updatedAt: "2026-12-12T00:00:00Z",
          },
        ]}
        recentLessons={[]}
        totalLessons={4}
        newsMetrics={{ inbox: 7, saved: 3, total: 10 }}
        initialCanWrite={true}
      />
    );

    expect(screen.queryByTestId("owner-action-strip")).toBeNull();
    const inboxLink = screen.getByRole("link", { name: /chờ xử lý/ });
    const savedLink = screen.getByRole("link", { name: /đã lưu/ });
    expect(inboxLink.getAttribute("href")).toBe("/news");
    expect(inboxLink.textContent).toContain("7");
    expect(savedLink.getAttribute("href")).toBe("/news?view=saved");
    expect(savedLink.textContent).toContain("3");
  });

  it("hides News card and Hôm nay (/digest) link from Visitors", () => {
    render(
      <PublicationHome
        topics={[]}
        recentLessons={[]}
        totalLessons={0}
        newsMetrics={{ inbox: 7, saved: 3, total: 10 }}
        initialCanWrite={false}
      />
    );

    expect(screen.queryByRole("link", { name: /News/ })).toBeNull();
    expect(screen.queryByTestId("home-digest-btn")).toBeNull();
    expect(screen.queryByTestId("owner-action-strip")).toBeNull();
  });

  it("preserves loadOwnerActionSignals contract with extracted due and stale query builders", async () => {
    prismaMock.knowledgeRelation.findMany.mockResolvedValue([]);
    prismaMock.knowledgeRelation.count.mockResolvedValue(0);
    prismaMock.roadmapItem.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    prismaMock.roadmapItem.findMany.mockResolvedValueOnce([
      {
        id: "due-1",
        slug: "embeddings",
        title: "Embeddings",
        nextReviewAt: new Date("2026-12-14T00:00:00Z"),
        roadmap: { slug: "ai", title: "AI" },
      },
    ]);
    prismaMock.newsItem.count.mockResolvedValueOnce(3).mockResolvedValueOnce(1);

    const signals = await loadOwnerActionSignals({
      topicSlug: "ai",
      now: new Date("2026-12-16T10:00:00Z"),
    });

    expect(signals.dueReviewCount).toBe(2);
    expect(signals.staleLearningCount).toBe(1);
    expect(signals.dueReviewLessons).toHaveLength(1);
    expect(signals.pendingNewsCount).toBe(3);
    expect(signals.stagedNewsCount).toBe(1);
  });
});
