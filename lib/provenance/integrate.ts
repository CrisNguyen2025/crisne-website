import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { duplicateResponse } from "@/lib/roadmap/duplicates";
import { canonicalLessonPair, isMissingTableError } from "@/lib/provenance/relations";

export async function linkRelatedLessons(
  lessonId: string,
  relatedLessonIds: string[] | undefined
): Promise<void> {
  if (!relatedLessonIds?.length) return;
  const uniqueTargets = Array.from(new Set(relatedLessonIds.filter((tid) => tid !== lessonId)));
  if (uniqueTargets.length === 0) return;

  try {
    const existingTargets = await prisma.roadmapItem.findMany({
      where: { id: { in: uniqueTargets } },
      select: { id: true },
    });
    if (existingTargets.length === 0) return;

    const pairs = existingTargets.map((target) => canonicalLessonPair(lessonId, target.id));
    const existingRelations = await prisma.knowledgeRelation.findMany({
      where: {
        relationType: "relates",
        OR: pairs.map(([fromLessonId, toLessonId]) => ({ fromLessonId, toLessonId })),
      },
      select: { fromLessonId: true, toLessonId: true },
    });
    const existingKeys = new Set(
      existingRelations.map((rel) => `${rel.fromLessonId}\0${rel.toLessonId}`)
    );
    const missingPairs = pairs.filter(
      ([fromLessonId, toLessonId]) => !existingKeys.has(`${fromLessonId}\0${toLessonId}`)
    );
    if (missingPairs.length === 0) return;

    await prisma.knowledgeRelation.createMany({
      data: missingPairs.map(([fromLessonId, toLessonId]) => ({
        fromLessonId,
        toLessonId,
        relationType: "relates",
      })),
    });
  } catch (relError) {
    if (!isMissingTableError(relError, "KnowledgeRelation")) {
      console.error("[provenance/integrate] Relation save warning:", relError);
    }
  }
}

export type IntegrateOutcomeError =
  | { kind: "roadmap_not_found" }
  | { kind: "lesson_not_found" }
  | { kind: "duplicate"; existing: { id: string; title: string; roadmapSlug: string } }
  | { kind: "already_integrated" };

export function integrateErrorResponse(outcome: IntegrateOutcomeError): NextResponse {
  switch (outcome.kind) {
    case "roadmap_not_found":
      return NextResponse.json({ error: "Roadmap not found" }, { status: 404 });
    case "lesson_not_found":
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    case "duplicate":
      return duplicateResponse("item", outcome.existing);
    case "already_integrated":
      return NextResponse.json(
        { error: "This news item is already in that lesson", code: "ALREADY_INTEGRATED" },
        { status: 409 }
      );
  }
}

export function resolveCompactSummary(
  requested: string | null | undefined,
  fallbackTldr: string | null,
  fallbackTitle: string,
  maxLength = 320
): string {
  const candidate = requested?.trim() || fallbackTldr?.trim() || fallbackTitle.trim();
  return candidate.slice(0, maxLength);
}
