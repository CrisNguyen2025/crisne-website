export type LessonStatus = "target" | "learning" | "known";

export type FsrsReviewOutcome = "again" | "hard" | "good" | "easy";

export type OwnerMemoryKind =
  | "profile"
  | "techstack"
  | "goal"
  | "preference"
  | "learning_note";

export type AcceptedOwnerMemoryKind = OwnerMemoryKind | "background" | "note";

export function normalizeOwnerMemoryKind(
  kind: AcceptedOwnerMemoryKind
): OwnerMemoryKind {
  if (kind === "background") return "profile";
  if (kind === "note") return "learning_note";
  return kind;
}

export interface OwnerMemoryDto {
  id: string;
  kind: OwnerMemoryKind;
  scopeTopicSlug: string | null;
  content: string;
  source: string;
  status: string;
  updatedAt: string;
}

export interface RoadmapSummaryDto {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  itemCount?: number;
  statusCounts?: Partial<Record<LessonStatus, number>>;
}

export interface RoadmapSectionRecordDto {
  id: string;
  title: string;
  description: string | null;
  order: number;
}

export interface ChecklistItemDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  section: string | null;
  order: number;
  content?: string;
  hasContent: boolean;
  readingMinutes?: number;
  status?: LessonStatus;
  statusUpdatedAt?: string | null;
  nextReviewAt?: string;
  reviewIntervalDays?: number;
  easeScore?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface RoadmapDetailResponseDto {
  roadmap: {
    id: string;
    slug: string;
    title: string;
    description: string | null;
    isLocked: boolean;
  };
  sections: string[];
  sectionRecords?: RoadmapSectionRecordDto[];
  items: ChecklistItemDto[];
}

export interface LessonDetailDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  section: string | null;
  order: number;
  content: string | null;
  status: LessonStatus;
  statusUpdatedAt: string | null;
  reviewIntervalDays: number | null;
  nextReviewAt: string | null;
  easeScore: number | null;
  roadmapSlug: string;
  roadmapTitle: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProvenanceDto {
  id: string;
  claimRefKey: string;
  sourceTitle: string;
  sourceUrl: string | null;
  supportSnippet: string;
  capturedAt: string;
}

export interface RelatedLessonDto {
  lessonId: string;
  lessonSlug: string | null;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  section: string | null;
  relationType: "relates" | "contradicts" | "prerequisite";
  status?: string;
  note?: string;
}

export interface LessonProvenanceResponseDto {
  provenances: ProvenanceDto[];
  orphans: ProvenanceDto[];
  relations?: RelatedLessonDto[];
}

export interface McpPassageDto {
  heading: string | null;
  anchor: string | null;
  text: string;
}

export interface McpRetrievedItemDto {
  doc_type: "topic" | "item";
  lesson_id: string;
  lesson_slug: string | null;
  topic_slug: string;
  topic_title: string;
  section: string | null;
  title: string;
  href: string;
  score: number;
  passages: McpPassageDto[];
}

export interface McpRetrieveResponseDto {
  index_ready: boolean;
  items: McpRetrievedItemDto[];
  fallback_used?: "keyword";
}

export interface GlobalSearchLessonHitDto {
  id: string;
  slug: string;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  section: string | null;
  snippet?: string;
}

export interface GlobalSearchResponseDto {
  lessons?: GlobalSearchLessonHitDto[];
}

export interface McpActionLessonDto {
  lesson_id: string;
  lesson_slug: string;
  topic_slug: string;
  topic_title: string;
  section: string | null;
  title: string;
  status: string;
  next_review_at: string | null;
  review_interval_days: number | null;
  status_updated_at: string | null;
}

export interface McpContradictionDto {
  lesson_id: string;
  lesson_slug: string;
  title: string;
  roadmap_slug: string;
  roadmap_title: string;
  related_lesson_id: string;
  related_lesson_slug: string;
  related_title: string;
  status: string;
  note: string | null;
}

export interface McpRadarSummaryDto {
  source_summary: string;
  known_tech: string[];
  in_progress_tech: string[];
  missing_gaps: string[];
}

export type ActionQueueScope = "all" | "digest" | "radar" | "contradicts";

export interface McpActionQueueResponseDto {
  scope: ActionQueueScope;
  due_reviews: McpActionLessonDto[];
  stale_learning: McpActionLessonDto[];
  next_targets: McpActionLessonDto[];
  contradicts: McpContradictionDto[];
  radar: McpRadarSummaryDto | null;
  pending_news_count: number;
  degraded_signals_only?: boolean;
}

export interface RoadmapSignalsResponseDto {
  contradicts: Array<{
    lessonId: string;
    lessonSlug: string;
    title: string;
    roadmapSlug: string;
    roadmapTitle: string;
    relatedLessonId: string;
    relatedLessonSlug: string;
    relatedTitle: string;
    status: string;
    note: string | null;
  }>;
  prerequisiteIds: string[];
  pendingNewsCount: number;
}
