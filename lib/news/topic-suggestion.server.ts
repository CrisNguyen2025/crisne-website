import type { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../prisma";
import {
  type NewsSourcePreviewDto,
  type NewsSourceTopicSuggestionDto,
  type NewsTopicOptionDto,
  parseJsonStringArray,
} from "./schemas";
import {
  type TopicCatalogEntry,
  isKnownAggregatorFeed,
  rankTopicsForFeed,
} from "./topic-suggestion";

const MAX_LESSONS_PER_TOPIC = 40;
const MAX_RECENT_ITEMS_PER_SOURCE = 15;

function isPrismaMissingTableOrColumnError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  return code === "P2021" || code === "P2022";
}

type RoadmapDbClient = Pick<
  PrismaClient,
  "roadmap" | "roadmapSection" | "newsSource" | "newsItem" | "knowledgeProvenance"
>;

export async function listNewsTopicOptions(
  db: Pick<PrismaClient, "roadmap"> = defaultPrisma
): Promise<NewsTopicOptionDto[]> {
  if (typeof db.roadmap?.findMany !== "function") return [];
  const rows = await db.roadmap.findMany({
    orderBy: { order: "asc" },
    select: {
      slug: true,
      title: true,
      description: true,
    },
  });
  return rows.map((row) => ({
    slug: row.slug,
    title: row.title,
    description: row.description,
  }));
}

export async function loadTopicSuggestionCatalog(
  db: Pick<PrismaClient, "roadmap"> & Partial<Pick<PrismaClient, "roadmapSection">> = defaultPrisma
): Promise<TopicCatalogEntry[]> {
  if (typeof db.roadmap?.findMany !== "function") return [];
  const rows = await db.roadmap.findMany({
    orderBy: { order: "asc" },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      items: {
        orderBy: { order: "asc" },
        take: MAX_LESSONS_PER_TOPIC,
        select: { title: true, section: true },
      },
    },
  });

  const sectionsByRoadmapId = new Map<string, string[]>();
  if (typeof db.roadmapSection?.findMany === "function") {
    try {
      const explicitSections = await db.roadmapSection.findMany({
        orderBy: { order: "asc" },
        select: { roadmapId: true, title: true },
      });
      for (const sec of explicitSections) {
        const list = sectionsByRoadmapId.get(sec.roadmapId) ?? [];
        list.push(sec.title);
        sectionsByRoadmapId.set(sec.roadmapId, list);
      }
    } catch (err) {
      if (!isPrismaMissingTableOrColumnError(err)) throw err;
    }
  }

  return rows.map((row) => {
    const sectionSet = new Set<string>(sectionsByRoadmapId.get(row.id) ?? []);
    for (const item of row.items) {
      const sec = item.section?.trim();
      if (sec) sectionSet.add(sec);
    }
    return {
      slug: row.slug,
      title: row.title,
      description: row.description,
      sectionTitles: [...sectionSet],
      lessonTitles: row.items.map((item) => item.title),
    };
  });
}

export async function attachTopicSuggestionsToPreview(
  preview: NewsSourcePreviewDto,
  db: Pick<PrismaClient, "roadmap"> = defaultPrisma
): Promise<NewsSourcePreviewDto> {
  try {
    const catalog = await loadTopicSuggestionCatalog(db);
    if (catalog.length === 0) {
      return { ...preview, suggestedTopics: [], recommendedTopicSlug: null };
    }
    const ranked = rankTopicsForFeed(
      {
        feedTitle: preview.feedTitle,
        feedUrl: preview.resolvedFeedUrl,
        domain: preview.siteHost,
        sampleTitles: preview.sampleItems
          .map((item) => item.title?.trim() ?? "")
          .filter(Boolean),
        isAggregator: isKnownAggregatorFeed(preview.siteHost, false, preview.warnings),
      },
      catalog
    );
    return {
      ...preview,
      suggestedTopics: ranked.suggestedTopics,
      recommendedTopicSlug: ranked.recommendedTopicSlug,
    };
  } catch {
    return preview;
  }
}

export interface SourceTopicBackfillPlanEntry {
  sourceId: string;
  name: string;
  feedUrl: string;
  domain: string;
  currentTopicSlug: string | null;
  recommendedTopicSlug: string | null;
  suggestedTopics: NewsSourceTopicSuggestionDto[];
  willUpdate: boolean;
  skipReason?: string;
}

function buildProvenanceCountsMap(
  rows: Array<{ sourceId: string | null; lesson: { roadmap: { slug: string } } }>
): Map<string, Record<string, number>> {
  const bySource = new Map<string, Record<string, number>>();
  for (const row of rows) {
    if (!row.sourceId) continue;
    const topicSlug = row.lesson.roadmap.slug;
    const bucket = bySource.get(row.sourceId) ?? {};
    bucket[topicSlug] = (bucket[topicSlug] ?? 0) + 1;
    bySource.set(row.sourceId, bucket);
  }
  return bySource;
}

export async function planExistingSourcesTopicBackfill(
  db: RoadmapDbClient = defaultPrisma,
  options: { overwrite?: boolean; skipTargets?: Set<string> } = {}
): Promise<SourceTopicBackfillPlanEntry[]> {
  const [catalog, sources, provenanceRows] = await Promise.all([
    loadTopicSuggestionCatalog(db),
    db.newsSource.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        feedUrl: true,
        domain: true,
        allowExternalLinks: true,
        defaultTopicSlug: true,
        items: {
          orderBy: { createdAt: "desc" },
          take: MAX_RECENT_ITEMS_PER_SOURCE,
          select: { title: true, tags: true },
        },
      },
    }),
    db.knowledgeProvenance
      .findMany({
        where: { sourceId: { not: null } },
        select: {
          sourceId: true,
          lesson: { select: { roadmap: { select: { slug: true } } } },
        },
      })
      .catch((err) => {
        if (!isPrismaMissingTableOrColumnError(err)) throw err;
        return [];
      }),
  ]);

  const validSlugs = new Set(catalog.map((entry) => entry.slug));
  const provBySource = buildProvenanceCountsMap(provenanceRows);
  const skipSet = options.skipTargets ?? new Set<string>();

  return sources.map((source) => {
    const sampleTitles = source.items.map((it) => it.title).filter(Boolean);
    const sampleTags = source.items.flatMap((it) => parseJsonStringArray(it.tags));
    const ranked = rankTopicsForFeed(
      {
        feedTitle: source.name,
        feedUrl: source.feedUrl,
        domain: source.domain,
        sampleTitles,
        sampleTags,
        provenanceCountsBySlug: provBySource.get(source.id),
        isAggregator: isKnownAggregatorFeed(source.domain, source.allowExternalLinks),
      },
      catalog
    );

    const hasValidExisting =
      Boolean(source.defaultTopicSlug) && validSlugs.has(source.defaultTopicSlug ?? "");
    const isSkipped =
      skipSet.has(source.id.toLowerCase()) ||
      skipSet.has(source.domain.toLowerCase()) ||
      skipSet.has(source.feedUrl.toLowerCase());

    if (isSkipped) {
      return {
        sourceId: source.id,
        name: source.name,
        feedUrl: source.feedUrl,
        domain: source.domain,
        currentTopicSlug: source.defaultTopicSlug,
        recommendedTopicSlug: ranked.recommendedTopicSlug,
        suggestedTopics: ranked.suggestedTopics,
        willUpdate: false,
        skipReason: "Bỏ qua theo cờ --skip",
      };
    }

    if (hasValidExisting && !options.overwrite) {
      return {
        sourceId: source.id,
        name: source.name,
        feedUrl: source.feedUrl,
        domain: source.domain,
        currentTopicSlug: source.defaultTopicSlug,
        recommendedTopicSlug: ranked.recommendedTopicSlug,
        suggestedTopics: ranked.suggestedTopics,
        willUpdate: false,
        skipReason: "Đã gán Topic hợp lệ",
      };
    }

    const nextSlug = ranked.recommendedTopicSlug;
    const willUpdate = Boolean(nextSlug && nextSlug !== source.defaultTopicSlug);
    return {
      sourceId: source.id,
      name: source.name,
      feedUrl: source.feedUrl,
      domain: source.domain,
      currentTopicSlug: source.defaultTopicSlug,
      recommendedTopicSlug: nextSlug,
      suggestedTopics: ranked.suggestedTopics,
      willUpdate,
      ...(!nextSlug ? { skipReason: "Giữ Nguồn tự do (đa chủ đề / chưa đủ độ tin cậy)" } : {}),
    };
  });
}
