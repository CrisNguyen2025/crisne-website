import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { type LessonProvenanceResponse, toProvenanceDto } from "@/lib/provenance/dto";
import { extractProvenanceKeys } from "@/lib/provenance/markers";
import {
  type RelatedLessonDto,
  isMissingTableError,
  toRelatedLessonDto,
} from "@/lib/provenance/relations";
import { getPublicationToken } from "@/lib/publication/service";
import { getCollectionShare } from "@/lib/publication/topic-tokens";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/v1/roadmaps/items/[id]/provenance — Owner only (ADR-0017).
 *
 * Matches markers at read time: a marker found in the content resolves by key whichever Lesson created it,
 * and Provenance of this Lesson whose marker was edited away comes back as `orphans` instead of being deleted.
 */
export async function GET(req: NextRequest, context: RouteContext) {
  // Checked here, not trusted to the middleware: it lets any request with a machine-key header through
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const lesson = await prisma.roadmapItem.findUnique({
      where: { id },
      select: { id: true, content: true, roadmapId: true, section: true },
    });
    if (!lesson) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }

    const keys = extractProvenanceKeys(lesson.content);
    const [inContent, orphanRows, publicationToken, sharedVia] = await Promise.all([
      keys.length ? prisma.knowledgeProvenance.findMany({ where: { claimRefKey: { in: keys } } }) : [],
      prisma.knowledgeProvenance.findMany({
        where: { lessonId: lesson.id, ...(keys.length ? { claimRefKey: { notIn: keys } } : {}) },
        orderBy: { createdAt: "asc" },
      }),
      getPublicationToken({ type: "lesson", id: lesson.id }),
      getCollectionShare(lesson),
    ]);

    let relations: RelatedLessonDto[] = [];
    try {
      const relRows = await prisma.knowledgeRelation.findMany({
        where: { OR: [{ fromLessonId: lesson.id }, { toLessonId: lesson.id }] },
        include: {
          fromLesson: {
            select: {
              id: true,
              slug: true,
              title: true,
              section: true,
              status: true,
              roadmap: { select: { slug: true, title: true } },
            },
          },
          toLesson: {
            select: {
              id: true,
              slug: true,
              title: true,
              section: true,
              status: true,
              roadmap: { select: { slug: true, title: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      });
      relations = relRows
        .filter((row) => row.status !== "dismissed")
        .map((row) => toRelatedLessonDto(row, lesson.id));
    } catch (relError) {
      if (!isMissingTableError(relError, "KnowledgeRelation")) throw relError;
    }

    const byKey = new Map(inContent.map((row) => [row.claimRefKey, row]));
    const body: LessonProvenanceResponse = {
      provenances: keys.flatMap((key) => {
        const row = byKey.get(key);
        return row ? [toProvenanceDto(row)] : [];
      }),
      orphans: orphanRows.map(toProvenanceDto),
      ...(relations.length > 0 ? { relations } : {}),
      publicationToken,
      sharedVia,
    };

    return NextResponse.json(body, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    console.error("[API GET /api/v1/roadmaps/items/[id]/provenance] Error:", error);
    return NextResponse.json({ error: "Failed to load provenance" }, { status: 500 });
  }
}
