// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const prismaMock = vi.hoisted(() => ({
  roadmap: { findUnique: vi.fn() },
  roadmapSection: { findMany: vi.fn() },
  knowledgeProvenance: { findMany: vi.fn() },
  knowledgeRelation: { findMany: vi.fn() },
}));

const writeAccessMock = vi.hoisted(() => ({
  hasWriteAccess: vi.fn(),
  requireWriteAccess: vi.fn(),
}));

const resolveRoadmapMock = vi.hoisted(() => ({
  findTopic: vi.fn(),
}));

const abotTriggerMock = vi.hoisted(() => ({
  triggerAbotPrompt: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth/write-access", () => writeAccessMock);
vi.mock("@/lib/roadmap/resolveRoadmap", () => resolveRoadmapMock);
vi.mock("@/lib/roadmap/abot-trigger", () => abotTriggerMock);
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
import {
  computeLessonContentMetrics,
  loadTopicEditorialHealth,
} from "@/lib/roadmap/editorial-health";
import type { OwnerActionSignalsDto } from "@/lib/roadmap/owner-signals";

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

describe("KH-2: OwnerActionStrip on PublicationHome", () => {
  afterEach(() => {
    cleanup();
  });

  const sampleSignals: OwnerActionSignalsDto = {
    contradicts: [
      {
        lessonId: "l-old",
        lessonSlug: "sdk-v1",
        title: "SDK v1",
        roadmapSlug: "ai",
        roadmapTitle: "AI",
        relatedLessonId: "l-new",
        relatedLessonSlug: "sdk-v2",
        relatedTitle: "SDK v2",
        status: "pending_review",
        note: "API split",
      },
    ],
    contradictsCount: 2,
    prerequisiteIds: [],
    pendingNewsCount: 4,
    stagedNewsCount: 3,
    dueReviewCount: 5,
    dueReviewLessons: [
      {
        id: "l-due",
        slug: "hybrid-rag",
        title: "Hybrid RAG",
        roadmapSlug: "ai",
        roadmapTitle: "AI",
        nextReviewAt: "2026-12-13T00:00:00Z",
      },
    ],
    staleLearningCount: 1,
  };

  it("renders Owner Action Strip when initialCanWrite=true and triggers /quiz prompt", () => {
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
        ownerActionSignals={sampleSignals}
        initialCanWrite={true}
      />
    );

    const strip = screen.getByTestId("owner-action-strip");
    expect(strip).toBeTruthy();
    expect(screen.getByTestId("owner-action-quiz").textContent).toContain(
      "Ôn hôm nay (5)"
    );
    expect(screen.getByTestId("owner-action-contradicts").textContent).toContain(
      "2 bài cần rà soát"
    );
    expect(screen.getByTestId("owner-action-staged-news").textContent).toContain(
      "3 tin chờ IDE"
    );
    expect(screen.getByTestId("owner-action-stale").textContent).toContain(
      "1 bài học dở"
    );

    fireEvent.click(screen.getByTestId("owner-action-quiz"));
    expect(abotTriggerMock.triggerAbotPrompt).toHaveBeenCalledWith(
      "/quiz Hybrid RAG"
    );
  });

  it("NEVER renders Owner Action Strip for Visitors even if signals prop is passed", () => {
    render(
      <PublicationHome
        topics={[]}
        recentLessons={[]}
        totalLessons={0}
        ownerActionSignals={sampleSignals}
        initialCanWrite={false}
      />
    );

    expect(screen.queryByTestId("owner-action-strip")).toBeNull();
  });
});
