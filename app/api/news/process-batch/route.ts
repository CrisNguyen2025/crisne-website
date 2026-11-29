import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { prisma } from "@/lib/prisma";
import {
  type IntegrateOutcomeError,
  integrateErrorResponse,
  linkRelatedLessons,
  resolveCompactSummary,
} from "@/lib/provenance/integrate";
import { buildStatementsHtml, createClaimRefKey } from "@/lib/provenance/markers";
import {
  ProcessBatchRequestSchema,
  type ProcessBatchResponse,
} from "@/lib/provenance/schemas";
import { createLesson } from "@/lib/roadmap/create-lesson";
import { findDuplicate } from "@/lib/roadmap/duplicates";
import { isReservedTopicSlug } from "@/lib/roadmap/paths";
import { notifyRoadmapChanged } from "@/lib/roadmap/rag-reindex";
import { slugify } from "@/lib/utils";

export const dynamic = "force-dynamic";

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function resolveOrCreateRoadmapSlug(
  tx: TxClient,
  roadmapSlug: string | undefined,
  newTopicTitle: string | undefined
): Promise<string> {
  if (roadmapSlug) return roadmapSlug;
  if (!newTopicTitle) return "";
  const topics = await tx.roadmap.findMany({
    select: { id: true, slug: true, title: true },
  });
  const baseSlug = slugify(newTopicTitle) || `topic-${Date.now()}`;
  const candidateSlug = isReservedTopicSlug(baseSlug) ? `${baseSlug}-topic` : baseSlug;
  const existingTopic =
    findDuplicate(topics, newTopicTitle) ?? topics.find((t) => t.slug === candidateSlug);
  if (existingTopic) return existingTopic.slug;

  const createdTopic = await tx.roadmap.create({
    data: {
      slug: candidateSlug,
      title: newTopicTitle.trim(),
      order: topics.length + 1,
    },
  });
  return createdTopic.slug;
}

type BatchTxOutcome =
  | { kind: "ok"; lesson: ProcessBatchResponse["lesson"] }
  | IntegrateOutcomeError;

/**
 * POST /api/news/process-batch — Owner only. Synthesizes multiple Saved NewsItems into one new or
 * existing Lesson (with sentence-level KnowledgeProvenance and Lesson-level KnowledgeRelation),
 * and archives the processed NewsItems into `savedArchived` with compact summaries atomically.
 */
export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = ProcessBatchRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const body = parsed.data;

  try {
    const sourceIds = body.sources.map((s) => s.newsItemId);
    const newsRows = await prisma.newsItem.findMany({
      where: { id: { in: sourceIds } },
      include: { source: { select: { name: true } } },
    });
    const newsById = new Map(newsRows.map((row) => [row.id, row]));

    if (newsById.size !== sourceIds.length) {
      return NextResponse.json({ error: "One or more news items not found" }, { status: 404 });
    }
    for (const row of newsRows) {
      if (row.ingestStatus !== "ready" || row.reviewStatus === "dismissed") {
        return NextResponse.json(
          { error: "All selected news items must be ready and not dismissed", code: "NOT_INTEGRABLE" },
          { status: 409 }
        );
      }
    }

    const markedSources = body.sources.map((src) => {
      const newsItem = newsById.get(src.newsItemId)!;
      const markedStatements = src.statements.map((st) => ({
        ...st,
        claimRefKey: createClaimRefKey(),
      }));
      return {
        newsItem,
        compactSummary: resolveCompactSummary(src.compactSummary, newsItem.tldr, newsItem.title),
        markedStatements,
      };
    });

    const allMarkedStatements = markedSources.flatMap((src) => src.markedStatements);
    const statementsHtml = buildStatementsHtml(allMarkedStatements);
    const archivedAt = new Date();

    const outcome = await prisma.$transaction(async (tx): Promise<BatchTxOutcome> => {
      let lesson: ProcessBatchResponse["lesson"];

      if (body.mode === "create_lesson") {
        const targetRoadmapSlug = await resolveOrCreateRoadmapSlug(
          tx,
          body.roadmapSlug,
          body.newTopicTitle
        );
        const created = await createLesson(tx, {
          roadmapSlug: targetRoadmapSlug,
          section: body.section,
          title: body.title,
          description: body.description,
          content: statementsHtml,
          status: body.status,
        });
        if (created.kind !== "created") return created;
        lesson = { id: created.item.id, slug: created.item.slug, roadmapSlug: created.roadmapSlug };
      } else {
        const existing = await tx.roadmapItem.findUnique({
          where: { id: body.lessonId },
          select: { id: true, slug: true, content: true, roadmap: { select: { slug: true } } },
        });
        if (!existing) return { kind: "lesson_not_found" };

        const alreadyIntegrated = await tx.knowledgeProvenance.findFirst({
          where: { lessonId: existing.id, newsItemId: { in: sourceIds } },
          select: { id: true },
        });
        if (alreadyIntegrated) return { kind: "already_integrated" };

        await tx.roadmapItem.update({
          where: { id: existing.id },
          data: { content: `${existing.content ?? ""}${statementsHtml}` },
        });
        lesson = { id: existing.id, slug: existing.slug, roadmapSlug: existing.roadmap.slug };
      }

      await tx.knowledgeProvenance.createMany({
        data: markedSources.flatMap(({ newsItem, markedStatements }) =>
          markedStatements.map((s) => ({
            lessonId: lesson.id,
            claimRefKey: s.claimRefKey,
            newsItemId: newsItem.id,
            sourceId: newsItem.sourceId,
            sourceName: newsItem.source?.name || newsItem.domain,
            sourceUrl: newsItem.canonicalUrl,
            sourceTitle: newsItem.title,
            excerpt: s.excerpt,
            authorType: s.authorType,
            collectedAt: newsItem.createdAt,
            extractedAt: newsItem.extractedAt,
          }))
        ),
      });

      await Promise.all(
        markedSources.map(({ newsItem, compactSummary }) =>
          tx.newsItem.update({
            where: { id: newsItem.id },
            data: {
              isSaved: true,
              archivedAt,
              compactSummary,
            },
          })
        )
      );

      return { kind: "ok", lesson };
    });

    if (outcome.kind !== "ok") {
      return integrateErrorResponse(outcome);
    }

    await linkRelatedLessons(outcome.lesson.id, body.relatedLessonIds);
    notifyRoadmapChanged();

    const response: ProcessBatchResponse = {
      lesson: outcome.lesson,
      provenanceCount: allMarkedStatements.length,
      archivedCount: markedSources.length,
    };
    return NextResponse.json(response, { status: 201 });
  } catch (error) {
    console.error("[API POST /api/news/process-batch] Error:", error);
    return NextResponse.json({ error: "Failed to process news batch" }, { status: 500 });
  }
}
