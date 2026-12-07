import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { exportSourcesToOpml, parseOpmlFeeds } from "@/lib/news/opml";
import {
  NewsSourceConflictError,
  createNewsSource,
  listNewsSources,
} from "@/lib/news/sources";
import { rankTopicsForFeed } from "@/lib/news/topic-suggestion";
import {
  listNewsTopicOptions,
  loadTopicSuggestionCatalog,
} from "@/lib/news/topic-suggestion.server";
import { UrlGuardError } from "@/lib/news/url-guard";

export const dynamic = "force-dynamic";

const OpmlImportRequestSchema = z.object({
  xml: z.string().min(1).max(512 * 1024),
});

export async function GET(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const [sources, topics] = await Promise.all([
      listNewsSources(),
      listNewsTopicOptions().catch(() => []),
    ]);
    const topicTitlesBySlug = new Map(topics.map((topic) => [topic.slug, topic.title]));
    const xml = exportSourcesToOpml(sources, topicTitlesBySlug);
    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "text/x-opml+xml; charset=utf-8",
        "Content-Disposition": 'attachment; filename="cgent-news-sources.opml"',
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("[API GET /api/news/sources/opml] Error:", error);
    return NextResponse.json({ error: "Failed to export OPML" }, { status: 500 });
  }
}

async function importOpmlFeeds(feeds: ReturnType<typeof parseOpmlFeeds>) {
  let imported = 0;
  let skipped = 0;
  const errors: { feedUrl: string; message: string }[] = [];
  const catalog = await loadTopicSuggestionCatalog().catch(() => []);

  for (const feed of feeds) {
    try {
      const { recommendedTopicSlug } = rankTopicsForFeed(
        {
          feedTitle: feed.name,
          feedUrl: feed.feedUrl,
          folderName: feed.folderName,
        },
        catalog
      );
      await createNewsSource({
        name: feed.name,
        feedUrl: feed.feedUrl,
        enabled: true,
        ...(recommendedTopicSlug ? { defaultTopicSlug: recommendedTopicSlug } : {}),
      });
      imported++;
    } catch (error) {
      if (error instanceof NewsSourceConflictError) {
        skipped++;
      } else if (error instanceof UrlGuardError) {
        errors.push({ feedUrl: feed.feedUrl, message: error.message });
      } else {
        console.error("[API POST /api/news/sources/opml] Feed import failed:", error);
        errors.push({ feedUrl: feed.feedUrl, message: "Không thể thêm feed" });
      }
    }
  }

  return { total: feeds.length, imported, skipped, errors };
}

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = OpmlImportRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  let feeds: ReturnType<typeof parseOpmlFeeds>;
  try {
    feeds = parseOpmlFeeds(parsed.data.xml);
  } catch (error) {
    console.warn("[API POST /api/news/sources/opml] Invalid OPML:", error);
    return NextResponse.json({ error: "Invalid OPML file" }, { status: 400 });
  }

  const result = await importOpmlFeeds(feeds);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
