export type LessonStatus = "target" | "learning" | "known";

export type FsrsReviewOutcome = "again" | "hard" | "good" | "easy";

export type OwnerMemoryKind =
  | "profile"
  | "techstack"
  | "goal"
  | "preference"
  | "learning_note";

export type OwnerMemoryStatus = "active" | "pending" | "archived";

export type OwnerMemoryStatusFilter = OwnerMemoryStatus | "all";

export type OwnerMemoryOriginFilter = "all" | "explicit" | "auto";

export type AcceptedOwnerMemoryKind = OwnerMemoryKind | "background" | "note";

export type OwnerMemoryTtlPreset = "1h" | "24h" | "7d" | "30d" | "none";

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
  replacesMemoryId?: string | null;
  confidence?: number | null;
  validTo?: string | null;
  evidenceSnippet?: string | null;
  useCount?: number;
  lastUsedAt?: string | null;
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

export interface LessonEditorialHealthDto {
  wordCount: number;
  h2Count: number;
  oversizedParagraphs: number;
  provenanceCount: number;
  orphanProvenanceCount: number;
  activeContradictions: number;
  daysSinceUpdated: number;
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
  editorialHealth?: LessonEditorialHealthDto;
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

export type KnowledgeRelationType = "relates" | "contradicts" | "prerequisite";

export type KnowledgeRelationStatus =
  | "accepted"
  | "dismissed"
  | "pending_review";

export type ProvenanceAuthorType = "human" | "ai_generated" | "ai_assisted";

export interface ProvenanceDto {
  claimRefKey: string;
  sourceName: string;
  sourceUrl: string;
  sourceTitle: string;
  excerpt: string;
  authorType: string;
  relationType: string;
  collectedAt: string;
  extractedAt: string | null;
  hasSnapshot?: boolean;
}

export interface RelatedLessonDto {
  lessonId: string;
  lessonSlug: string | null;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  section: string | null;
  relationType: KnowledgeRelationType;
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
  topicSlug?: string;
  topicTitle?: string;
  roadmapSlug?: string;
  roadmapTitle?: string;
  section: string | null;
  href?: string;
  matchedHeading?: string | null;
  snippet?: string | { text: string } | null;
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
  version_drift?: string[];
}

export interface McpQuizGapItemDto {
  id: string;
  topic_slug: string | null;
  lesson_id: string | null;
  summary: string;
  created_at: string | null;
}

export type ActionQueueScope = "all" | "digest" | "radar" | "contradicts";

export interface McpActionQueueResponseDto {
  scope: ActionQueueScope;
  due_reviews: McpActionLessonDto[];
  stale_learning: McpActionLessonDto[];
  next_targets: McpActionLessonDto[];
  contradicts: McpContradictionDto[];
  quiz_gaps?: McpQuizGapItemDto[];
  radar: McpRadarSummaryDto | null;
  pending_news_count: number;
  staged_news_count?: number;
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
  stagedNewsCount?: number;
}

export type NewsFeedView =
  | "inbox"
  | "saved"
  | "staged"
  | "savedArchived"
  | "dismissed"
  | "done"
  | "unread"
  | "all"
  | "draft"
  | "queue";

export type NewsIngestStatus =
  | "queued"
  | "processing"
  | "ready"
  | "partial"
  | "failed";

export type NewsTriageAction = "save" | "dismiss" | "mark_read" | "reingest";

export interface NewsLinkedLessonDto {
  lessonId: string;
  lessonSlug: string;
  roadmapSlug: string;
  title: string;
}

export interface RawNewsItemDto {
  id: string;
  sourceUrl: string;
  canonicalUrl: string;
  domain: string;
  platform: string;
  origin: string;
  title: string;
  author: string | null;
  tldr: string | null;
  takeaways: string[];
  summaryMeta?: Record<string, unknown> | null;
  tags: string[];
  personalNote: string | null;
  ingestStatus: NewsIngestStatus;
  reviewStatus: string;
  readState: string;
  isSaved: boolean;
  extractionMethod: string | null;
  extractionError: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  compactSummary: string | null;
  linkedLessons?: NewsLinkedLessonDto[];
  publicationToken?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewsIdeStageDto {
  stagedAt: string;
  targetTopicSlug?: string | null;
  targetLessonId?: string | null;
  writeModeHint?: "append" | "replace_h2" | "create_lesson" | null;
  note?: string | null;
}

export interface CompactNewsItemDto {
  updatedAt?: string;
  id: string;
  title: string;
  sourceUrl: string;
  domain: string;
  platform: string;
  origin: string;
  ingestStatus: NewsIngestStatus;
  reviewStatus: string;
  readState: string;
  isSaved: boolean;
  tldr: string | null;
  tags: string[];
  personalNote: string | null;
  compactSummary: string | null;
  ideStage?: NewsIdeStageDto | null;
  linkedLessons: NewsLinkedLessonDto[];
  publishedAt: string | null;
  createdAt: string;
}

export interface NewsDetailDto extends CompactNewsItemDto {
  canonicalUrl: string;
  author: string | null;
  takeaways: string[];
  summaryMeta: Record<string, unknown> | null;
  extractionMethod: string | null;
  extractionError: string | null;
  archivedAt: string | null;
  updatedAt: string;
  rawText?: string | null;
  rawTextTruncated?: boolean;
  rawTextSource?: "snapshot" | "feed" | null;
}

export interface ProcessBatchStatementInput {
  statementId?: string;
  text: string;
  excerpt: string;
  authorType: ProvenanceAuthorType;
}

export interface ProcessBatchSourceInput {
  newsItemId: string;
  compactSummary?: string | null;
  statements: ProcessBatchStatementInput[];
}

export interface ProcessBatchDraftBlockInput {
  kind?: "paragraph" | "bullet_list" | "callout" | "code";
  subheading?: string | null;
  text: string;
  items?: string[] | null;
  calloutTone?: "info" | "warning" | "success" | "error" | null;
  language?: string | null;
  statementIds: string[];
}

export interface ProcessBatchDraftSectionInput {
  placement: "existing_h2" | "replace_h2" | "new_h2";
  heading: string;
  blocks: ProcessBatchDraftBlockInput[];
}

export interface ProcessBatchDraftMetaInput {
  traceId: string | null;
  totalBlocks: number;
  editedBlocks: number;
  removedBlocks: number;
  restoredSkipped: number;
}

export type ProcessBatchInputDto =
  | {
      mode: "create_lesson";
      roadmapSlug?: string;
      newTopicTitle?: string;
      section?: string | null;
      title: string;
      description?: string | null;
      status?: LessonStatus;
      sources: ProcessBatchSourceInput[];
      relatedLessons?: Array<{
        lessonId: string;
        type: KnowledgeRelationType;
      }>;
      draft?: {
        sections: ProcessBatchDraftSectionInput[];
      };
      draftMeta?: ProcessBatchDraftMetaInput;
    }
  | {
      mode: "append_to_lesson";
      lessonId: string;
      sources: ProcessBatchSourceInput[];
      relatedLessons?: Array<{
        lessonId: string;
        type: KnowledgeRelationType;
      }>;
      draft?: {
        sections: ProcessBatchDraftSectionInput[];
      };
      draftMeta?: ProcessBatchDraftMetaInput;
    };

export interface ProcessBatchResponseDto {
  lesson: {
    id: string;
    slug: string;
    roadmapSlug: string;
  };
  provenanceCount: number;
  archivedCount: number;
  relocatedSections?: string[];
}

export interface MatchLessonHitDto {
  lessonId: string;
  lessonSlug: string;
  title: string;
  topicSlug: string;
  topicTitle: string;
  section: string | null;
  score: number;
  duplicateWarning: boolean;
  versionUpdateHint: boolean;
  contradictionWarning: boolean;
}

export interface MatchLessonsResponseDto {
  suggestedTopicSlug: string | null;
  suggestedTopicTitle: string | null;
  suggestedSection: string | null;
  matches: MatchLessonHitDto[];
  confidence?: number;
  recommendedAction?: string;
  matchReason?: string;
  suggestedLessonTitle?: string | null;
  suggestedNewGroup?: {
    kind: "new_section" | "new_topic";
    groupKey: string;
    groupLabel: string;
    topicSlug: string | null;
    topicTitle: string | null;
    section: string | null;
  };
}

export interface MatchBatchResponseDto {
  results: Record<string, MatchLessonsResponseDto>;
  failedIds: string[];
}

export interface DraftLessonRequestDto {
  mode: "create_lesson" | "append_to_lesson";
  lessonId?: string;
  roadmapSlug?: string;
  newTopicTitle?: string;
  section?: string | null;
  title: string;
  statements: Array<{
    id: string;
    newsItemId: string;
    text: string;
  }>;
}

export interface DraftLessonSkippedDto {
  statementId: string;
  reason: "covered_in_lesson" | "merged_duplicate" | "noise";
}

export interface DraftLessonApiResponseDto {
  mode: "draft" | "raw";
  draft?: {
    sections: ProcessBatchDraftSectionInput[];
    skipped: DraftLessonSkippedDto[];
    traceId: string | null;
  };
  reason?: string;
  lessonContent: string;
  lessonUpdatedAt: string | null;
}
