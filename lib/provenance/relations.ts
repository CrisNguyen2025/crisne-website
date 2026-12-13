import { z } from "zod";
import type { LessonStatus } from "@/lib/roadmap/status";

export const RELATION_TYPES = ["relates", "contradicts", "prerequisite"] as const;
export type KnowledgeRelationType = (typeof RELATION_TYPES)[number];

export const RELATION_STATUSES = ["accepted", "dismissed", "pending_review"] as const;
export type KnowledgeRelationStatus = (typeof RELATION_STATUSES)[number];

export type KnowledgeRelationDirection = "requires" | "unlocks";

export interface RelatedLessonDto {
  lessonId: string;
  lessonSlug: string;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  section: string | null;
  relationType: string;
  direction?: KnowledgeRelationDirection;
  lessonStatus?: LessonStatus;
  status?: KnowledgeRelationStatus;
  note?: string | null;
}

export interface LessonRelationsResponse {
  relations: RelatedLessonDto[];
}

export interface LessonExternalSourceDto {
  sourceName: string;
  sourceUrl: string;
  sourceTitle: string;
  relationType: string;
  collectedAt: string;
}

export interface BatchLessonProvenanceResponse {
  byLessonId: Record<string, LessonExternalSourceDto[]>;
}

export interface MatchLessonCandidateDto {
  lessonId: string;
  lessonSlug: string;
  title: string;
  topicSlug: string;
  topicTitle: string;
  section: string | null;
  score: number;
  duplicateWarning: boolean;
  versionUpdateHint: boolean;
  contradictionWarning?: boolean;
}

export interface SuggestedNewGroupDto {
  kind: "new_section" | "new_topic";
  groupKey: string;
  groupLabel: string;
  topicSlug: string | null;
  topicTitle: string | null;
  section: string | null;
}

export type MatchRecommendedAction =
  | "append_update"
  | "append_existing"
  | "create_in_section"
  | "create_in_topic"
  | "new_section"
  | "new_topic"
  | "archive_reference";

export interface MatchLessonsResponseDto {
  suggestedTopicSlug: string | null;
  suggestedTopicTitle: string | null;
  suggestedSection: string | null;
  matches: MatchLessonCandidateDto[];
  suggestedNewGroup?: SuggestedNewGroupDto | null;
  confidence?: number;
  recommendedAction?: MatchRecommendedAction;
  matchReason?: string;
  suggestedLessonTitle?: string | null;
}

export const CreateLessonRelationSchema = z.object({
  targetLessonId: z.string().trim().min(1),
  relationType: z.enum(RELATION_TYPES).optional().default("relates"),
  status: z.enum(RELATION_STATUSES).optional(),
  note: z.string().trim().max(500).nullable().optional(),
  newsItemId: z.string().trim().min(1).nullable().optional(),
});

export const UpdateLessonRelationSchema = z.object({
  targetLessonId: z.string().trim().min(1),
  relationType: z.enum(RELATION_TYPES).optional().default("contradicts"),
  status: z.enum(RELATION_STATUSES),
  note: z.string().trim().max(500).nullable().optional(),
});

export function defaultRelationStatus(relationType: string): KnowledgeRelationStatus {
  return relationType === "contradicts" ? "pending_review" : "accepted";
}

export const BatchLessonProvenanceRequestSchema = z.object({
  lessonIds: z.array(z.string().trim().min(1)).min(1).max(10),
});

export function canonicalLessonPair(lessonIdA: string, lessonIdB: string): [string, string] {
  const a = lessonIdA.trim();
  const b = lessonIdB.trim();
  if (!a || !b || a === b) {
    throw new Error("Cannot relate a Lesson to itself.");
  }
  return a < b ? [a, b] : [b, a];
}

/**
 * Resolves `(fromLessonId, toLessonId)` preserving direction for `prerequisite` DAG edges
 * (`sourceLessonId` is the prerequisite -> `targetLessonId` is the dependent lesson),
 * while canonicalizing symmetric edge types (`relates`, `contradicts`).
 */
export function resolveRelationPair(
  sourceLessonId: string,
  targetLessonId: string,
  relationType: string
): [string, string] {
  const from = sourceLessonId.trim();
  const to = targetLessonId.trim();
  if (!from || !to || from === to) {
    throw new Error("Cannot relate a Lesson to itself.");
  }
  if (relationType === "prerequisite") {
    return [from, to];
  }
  return canonicalLessonPair(from, to);
}

function buildPrerequisiteAdjacency(
  edges: ReadonlyArray<{ fromLessonId: string; toLessonId: string }>
): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adj.get(edge.fromLessonId) ?? [];
    list.push(edge.toLessonId);
    adj.set(edge.fromLessonId, list);
  }
  return adj;
}

function stepDagFrontier(
  adj: Map<string, string[]>,
  frontier: string[],
  visited: Set<string>,
  start: string
): { foundCycle: boolean; nextFrontier: string[] } {
  const nextFrontier: string[] = [];
  for (const node of frontier) {
    for (const next of adj.get(node) ?? []) {
      if (next === start) return { foundCycle: true, nextFrontier: [] };
      if (!visited.has(next)) {
        visited.add(next);
        nextFrontier.push(next);
      }
    }
  }
  return { foundCycle: false, nextFrontier };
}

/**
 * Detects whether adding directed edge `fromLessonId -> toLessonId` introduces a cycle
 * in the `prerequisite` DAG (bounded BFS from `toLessonId`).
 */
export function wouldCreatePrerequisiteCycle(
  edges: ReadonlyArray<{ fromLessonId: string; toLessonId: string }>,
  fromLessonId: string,
  toLessonId: string,
  maxDepth = 15
): boolean {
  const start = fromLessonId.trim();
  const target = toLessonId.trim();
  if (!start || !target || start === target) return true;

  const adj = buildPrerequisiteAdjacency(edges);
  const visited = new Set<string>([target]);
  let frontier: string[] = [target];
  for (let depth = 0; frontier.length > 0 && depth < maxDepth; depth += 1) {
    const step = stepDagFrontier(adj, frontier, visited, start);
    if (step.foundCycle) return true;
    frontier = step.nextFrontier;
  }
  return false;
}

export interface RelationRowLessonSummary {
  id: string;
  slug: string;
  title: string;
  section: string | null;
  status?: string | null;
  roadmap: { slug: string; title: string };
}

export interface RelationRowWithLessons {
  fromLessonId: string;
  toLessonId: string;
  relationType: string;
  status: string;
  note: string | null;
  fromLesson: RelationRowLessonSummary;
  toLesson: RelationRowLessonSummary;
}

function parseLessonStatusValue(raw: string | null | undefined): LessonStatus | undefined {
  if (raw === "target" || raw === "learning" || raw === "known") return raw;
  return undefined;
}

export function toRelatedLessonDto(
  row: RelationRowWithLessons,
  currentLessonId: string
): RelatedLessonDto {
  const isFromCurrent = row.fromLessonId === currentLessonId;
  const other = isFromCurrent ? row.toLesson : row.fromLesson;
  const rowStatus = row.status as KnowledgeRelationStatus | undefined;
  const isPrereq = row.relationType === "prerequisite";
  const lessonStatus = isPrereq ? parseLessonStatusValue(other.status) : undefined;

  return {
    lessonId: other.id,
    lessonSlug: other.slug,
    title: other.title,
    roadmapSlug: other.roadmap.slug,
    roadmapTitle: other.roadmap.title,
    section: other.section,
    relationType: row.relationType,
    ...(isPrereq ? { direction: isFromCurrent ? "unlocks" : "requires" } : {}),
    ...(lessonStatus ? { lessonStatus } : {}),
    ...(rowStatus && rowStatus !== "accepted" ? { status: rowStatus } : {}),
    ...(row.note ? { note: row.note } : {}),
  };
}

export function isMissingTableError(error: unknown, tableName: string): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes(`no such table: ${tableName}`) ||
    error.message.includes(`The table \`main.${tableName}\` does not exist`)
  );
}
