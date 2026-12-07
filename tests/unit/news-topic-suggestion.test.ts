import { describe, expect, it } from "vitest";
import {
  type TopicCatalogEntry,
  isKnownAggregatorFeed,
  rankTopicsForFeed,
} from "@/lib/news/topic-suggestion";

const SAMPLE_CATALOG: TopicCatalogEntry[] = [
  {
    slug: "frontend",
    title: "Frontend",
    description: "CSS, HTML, Accessibility & Design Systems",
  },
  {
    slug: "backend-gup-ti",
    title: "Backend",
    description: "Distributed Systems, FastAPI, SQL & Queues",
  },
  {
    slug: "ai-agent",
    title: "Ai Agent",
    sectionTitles: ["Keywords"],
    lessonTitles: [
      "Kiến trúc AI Agent hiện đại: Vòng lặp ReAct, Tools & Memory",
      "Thiết kế Tool Use, Guardrails & Đánh giá Agent (Evals)",
      "Keywords: RAG Ingestion & Indexing",
      "Keywords: Evaluation & LLMOps",
    ],
  },
  {
    slug: "agent-skills",
    title: "Agent Tools (Skills/Plugins)",
    lessonTitles: [
      "Floorplan: plugin cho Claude Code và Codex vẽ bản đồ bấm cho toàn bộ app",
    ],
  },
  {
    slug: "nextjs",
    title: "Next.js",
    description:
      "Hệ thống tri thức toàn diện về Next.js App Router, Server Actions, Cache Components, Turbopack",
    sectionTitles: ["Nền tảng App Router & Mô hình Rendering"],
    lessonTitles: [
      "Mô hình Cache Components: use cache, cacheLife & cacheTag",
      "Kiến trúc Turbopack, React Compiler & Triển khai Self-Hosting",
    ],
  },
];

describe("rankTopicsForFeed & aggregator detection", () => {
  it("recommends nextjs with high confidence for Next.js blog and GitHub releases.atom", () => {
    const githubRelease = rankTopicsForFeed(
      {
        feedTitle: "Release notes from next.js",
        feedUrl: "https://github.com/vercel/next.js/releases.atom",
        domain: "github.com",
        sampleTitles: ["v16.5.0", "v16.4.5"],
      },
      SAMPLE_CATALOG
    );
    expect(githubRelease.recommendedTopicSlug).toBe("nextjs");
    expect(githubRelease.suggestedTopics[0]?.slug).toBe("nextjs");
    expect(githubRelease.suggestedTopics[0]?.confidence).toBe("high");

    const officialBlog = rankTopicsForFeed(
      {
        feedTitle: "Updates",
        feedUrl: "https://nextjs.org/feed.xml",
        domain: "nextjs.org",
      },
      SAMPLE_CATALOG
    );
    expect(officialBlog.recommendedTopicSlug).toBe("nextjs");
  });

  it("matches by clean Topic title even when the slug carries an extra suffix", () => {
    const backendFeed = rankTopicsForFeed(
      {
        feedTitle: "Backend Engineering Weekly",
        feedUrl: "https://engineering.example.org/rss.xml",
        domain: "engineering.example.org",
      },
      SAMPLE_CATALOG
    );
    expect(backendFeed.recommendedTopicSlug).toBe("backend-gup-ti");
    expect(backendFeed.suggestedTopics[0]?.title).toBe("Backend");
  });

  it("does not false-match 2-char 'ai' inside unrelated words like tailwind or domain", () => {
    const cssFeed = rankTopicsForFeed(
      {
        feedTitle: "Tailwind CSS & Main Domain Styling",
        feedUrl: "https://tailwindcss.com/feeds/feed.xml",
        domain: "tailwindcss.com",
        sampleTitles: ["Container queries in CSS", "Accessible HTML forms"],
      },
      SAMPLE_CATALOG
    );
    expect(cssFeed.suggestedTopics.some((t) => t.slug === "ai-agent")).toBe(false);
  });

  it("keeps multi-topic engineering blogs and aggregators unbound (recommendedTopicSlug = null) while returning suggestion chips", () => {
    expect(isKnownAggregatorFeed("news.ycombinator.com")).toBe(true);
    expect(
      isKnownAggregatorFeed("curator.example", false, [
        "3/5 link mẫu trỏ sang domain khác (aggregator).",
      ])
    ).toBe(true);

    const aggregator = rankTopicsForFeed(
      {
        feedTitle: "Hacker News: Next.js",
        feedUrl: "https://news.ycombinator.com/rss",
        domain: "news.ycombinator.com",
        sampleTitles: ["Next.js 16 Turbopack", "App Router guide"],
      },
      SAMPLE_CATALOG
    );
    expect(aggregator.recommendedTopicSlug).toBeNull();
    expect(aggregator.suggestedTopics[0]?.slug).toBe("nextjs");

    const polyglotBlog = rankTopicsForFeed(
      {
        feedTitle: "Vercel Engineering",
        feedUrl: "https://vercel.com/atom",
        domain: "vercel.com",
        sampleTitles: [
          "Turbopack and App Router Server Actions",
          "Building ReAct Guardrails and LLMOps Evals",
        ],
      },
      SAMPLE_CATALOG
    );
    expect(polyglotBlog.recommendedTopicSlug).toBeNull();
    const suggestedSlugs = polyglotBlog.suggestedTopics.map((s) => s.slug);
    expect(suggestedSlugs).toContain("nextjs");
    expect(suggestedSlugs).toContain("ai-agent");
  });

  it("uses dominant KnowledgeProvenance history for existing sources but leaves 50/50 split sources unbound", () => {
    const dominant = rankTopicsForFeed(
      {
        feedTitle: "OpenAI News",
        feedUrl: "https://openai.com/news/rss.xml",
        domain: "openai.com",
        provenanceCountsBySlug: { "ai-agent": 20 },
      },
      SAMPLE_CATALOG
    );
    expect(dominant.recommendedTopicSlug).toBe("ai-agent");
    expect(dominant.suggestedTopics[0]?.reason).toContain("100%");

    const split = rankTopicsForFeed(
      {
        feedTitle: "General Tech Digest",
        feedUrl: "https://digest.example.com/rss.xml",
        domain: "digest.example.com",
        provenanceCountsBySlug: { nextjs: 5, "ai-agent": 5 },
      },
      SAMPLE_CATALOG
    );
    expect(split.recommendedTopicSlug).toBeNull();
    expect(split.suggestedTopics.length).toBe(2);
  });
});
