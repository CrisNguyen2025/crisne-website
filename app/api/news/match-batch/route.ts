import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { prisma } from "@/lib/prisma";
import {
  AbotBatchEndpointUnsupportedError,
  fetchMatchLessonsBatchFromAbot,
  fetchMatchLessonsFromAbot,
  suggestNewGroupsFromAbot,
} from "@/lib/provenance/match-lessons";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";
import { MatchBatchRequestSchema } from "@/lib/provenance/schemas";

export const dynamic = "force-dynamic";

const MATCH_CONCURRENCY = 3;

interface MatchRow {
  id: string;
  title: string;
  tldr: string | null;
  takeaways: string;
  summaryMeta: string | null;
  tags: string;
}

async function runChunkedLessonMatches(
  rows: MatchRow[],
  config: { baseUrl: string; internalKey: string }
): Promise<{ results: Record<string, MatchLessonsResponseDto>; failedIds: string[] }> {
  const results: Record<string, MatchLessonsResponseDto> = {};
  const failedIds: string[] = [];

  for (let i = 0; i < rows.length; i += MATCH_CONCURRENCY) {
    const chunk = rows.slice(i, i + MATCH_CONCURRENCY);
    const settled = await Promise.allSettled(
      chunk.map(async (item) => ({
        id: item.id,
        matched: await fetchMatchLessonsFromAbot(item, config),
      }))
    );
    for (let j = 0; j < settled.length; j++) {
      const outcome = settled[j];
      if (outcome.status === "fulfilled") {
        results[outcome.value.id] = outcome.value.matched;
      } else {
        failedIds.push(chunk[j].id);
      }
    }
  }
  return { results, failedIds };
}

async function attachSuggestedNewGroups(
  rows: MatchRow[],
  results: Record<string, MatchLessonsResponseDto>,
  config: { baseUrl: string; internalKey: string }
): Promise<void> {
  // Only propose new groups when an item has no existing Topic match at all (Topic-first)
  const unmatchedItems = rows.filter((row) => {
    const matched = results[row.id];
    return Boolean(matched && !matched.suggestedTopicSlug);
  });
  if (unmatchedItems.length === 0) return;

  const newGroups = await suggestNewGroupsFromAbot(unmatchedItems, config);
  for (const [id, group] of Object.entries(newGroups)) {
    if (results[id]) {
      results[id].suggestedNewGroup = group;
    }
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const baseUrl = process.env.RAG_SERVICE_URL;
  const internalKey = process.env.RAG_INTERNAL_KEY;
  if (!baseUrl || !internalKey) {
    return NextResponse.json(
      { error: "Roadmap Assistant chưa được cấu hình." },
      { status: 503 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = MatchBatchRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const uniqueIds = Array.from(new Set(parsed.data.newsItemIds));
    const rows = await prisma.newsItem.findMany({
      where: {
        id: { in: uniqueIds },
        reviewStatus: { not: "dismissed" },
      },
      select: {
        id: true,
        title: true,
        tldr: true,
        takeaways: true,
        summaryMeta: true,
        tags: true,
      },
    });
    if (rows.length === 0) {
      return NextResponse.json({ results: {}, failedIds: uniqueIds });
    }

    const config = { baseUrl, internalKey };
    let results: Record<string, MatchLessonsResponseDto> = {};
    let failedIds: string[] = [];

    try {
      const batchOutcome = await fetchMatchLessonsBatchFromAbot(rows, config);
      results = batchOutcome.results;
      failedIds = batchOutcome.failedIds;
    } catch (error) {
      if (!(error instanceof AbotBatchEndpointUnsupportedError)) {
        throw error;
      }
      const legacy = await runChunkedLessonMatches(rows, config);
      results = legacy.results;
      failedIds = legacy.failedIds;
      if (Object.keys(results).length === 0 && failedIds.length > 0) {
        return NextResponse.json(
          { error: "Không thể đối chiếu Lesson từ Cbot." },
          { status: 502 }
        );
      }
      await attachSuggestedNewGroups(rows, results, config);
    }

    if (Object.keys(results).length === 0 && failedIds.length > 0) {
      return NextResponse.json(
        { error: "Không thể đối chiếu Lesson từ Cbot." },
        { status: 502 }
      );
    }

    return NextResponse.json(
      { results, failedIds },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("[API POST /api/news/match-batch] Error:", error);
    return NextResponse.json({ error: "Không thể đối chiếu Lesson liên quan." }, { status: 502 });
  }
}
