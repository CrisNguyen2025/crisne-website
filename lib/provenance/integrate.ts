import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { duplicateResponse } from "@/lib/roadmap/duplicates";
import {
  type KnowledgeRelationType,
  defaultRelationStatus,
  isMissingTableError,
  resolveRelationPair,
  wouldCreatePrerequisiteCycle,
} from "@/lib/provenance/relations";

async function filterNonCyclicRelationCandidates<
  T extends { fromLessonId: string; toLessonId: string; relationType: KnowledgeRelationType },
>(candidateRecords: T[]): Promise<T[]> {
  if (!candidateRecords.some((rec) => rec.relationType === "prerequisite")) {
    return candidateRecords;
  }
  const existingEdges = await prisma.knowledgeRelation.findMany({
    where: { relationType: "prerequisite", status: { not: "dismissed" } },
    select: { fromLessonId: true, toLessonId: true },
  });
  const acceptedEdges = [...existingEdges];
  return candidateRecords.filter((rec) => {
    if (rec.relationType !== "prerequisite") return true;
    if (wouldCreatePrerequisiteCycle(acceptedEdges, rec.fromLessonId, rec.toLessonId)) {
      return false;
    }
    acceptedEdges.push({ fromLessonId: rec.fromLessonId, toLessonId: rec.toLessonId });
    return true;
  });
}

export async function linkRelatedLessons(
  lessonId: string,
  relatedLessonIds: string[] | undefined,
  relatedLessons?: Array<{ lessonId: string; type: KnowledgeRelationType }>
): Promise<void> {
  const typeByTargetId = new Map<string, KnowledgeRelationType>();
  for (const rawId of relatedLessonIds ?? []) {
    const tid = rawId.trim();
    if (tid && tid !== lessonId && !typeByTargetId.has(tid)) {
      typeByTargetId.set(tid, "relates");
    }
  }
  for (const link of relatedLessons ?? []) {
    const tid = link.lessonId.trim();
    if (tid && tid !== lessonId) {
      typeByTargetId.set(tid, link.type);
    }
  }
  if (typeByTargetId.size === 0) return;

  try {
    const existingTargets = await prisma.roadmapItem.findMany({
      where: { id: { in: Array.from(typeByTargetId.keys()) } },
      select: { id: true },
    });
    if (existingTargets.length === 0) return;

    const candidateRecords = existingTargets.map((target) => {
      const relationType = typeByTargetId.get(target.id) ?? "relates";
      const [fromLessonId, toLessonId] = resolveRelationPair(lessonId, target.id, relationType);
      return {
        fromLessonId,
        toLessonId,
        relationType,
        status: defaultRelationStatus(relationType),
      };
    });

    const cycleFiltered = await filterNonCyclicRelationCandidates(candidateRecords);
    if (cycleFiltered.length === 0) return;

    const existingRelations = await prisma.knowledgeRelation.findMany({
      where: {
        OR: cycleFiltered.map((rec) => ({
          fromLessonId: rec.fromLessonId,
          toLessonId: rec.toLessonId,
          relationType: rec.relationType,
        })),
      },
      select: { fromLessonId: true, toLessonId: true, relationType: true },
    });
    const existingKeys = new Set(
      existingRelations.map((rel) => `${rel.fromLessonId}\0${rel.toLessonId}\0${rel.relationType}`)
    );
    const missingRecords = cycleFiltered.filter(
      (rec) => !existingKeys.has(`${rec.fromLessonId}\0${rec.toLessonId}\0${rec.relationType}`)
    );
    if (missingRecords.length === 0) return;

    await prisma.knowledgeRelation.createMany({
      data: missingRecords,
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
