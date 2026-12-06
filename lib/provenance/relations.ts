import { z } from "zod";

export const RELATION_TYPES = ["relates", "contradicts", "prerequisite"] as const;
export type KnowledgeRelationType = (typeof RELATION_TYPES)[number];

export const RELATION_STATUSES = ["accepted", "dismissed", "pending_review"] as const;
export type KnowledgeRelationStatus = (typeof RELATION_STATUSES)[number];

export interface RelatedLessonDto {
  lessonId: string;
  lessonSlug: string;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  section: string | null;
  relationType: string;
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

export function isMissingTableError(error: unknown, tableName: string): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes(`no such table: ${tableName}`) ||
    error.message.includes(`The table \`main.${tableName}\` does not exist`)
  );
}
