import type { PracticeQuestion } from "@/packages/cgent-mcp/src/practice-contract";
export const DIGEST_ALL_TOPICS = "__all__";
export const DIGEST_REVIEW_FETCH_LIMIT = 24;
export const DIGEST_MAX_EXCLUDE_IDS = 500;
export const DIGEST_INITIAL_VISIBLE_COUNT = 3;

export type DigestSessionSize = 1 | 3;
export type DigestReviewBucket = "due" | "unscheduled";

export interface DigestPrompt {
  kind: "heading" | "intro";
  promptTopic: string;
  excerptParagraphs: string[];
  anchor: string | null;
  truncated: boolean;
}

export interface DigestTopicOption {
  id: string;
  slug: string;
  title: string;
}

export interface DigestReviewItem {
  practice?: { question: PracticeQuestion; revision: number };
  id: string;
  slug: string;
  title: string;
  section: string | null;
  roadmapSlug: string;
  roadmapTitle: string;
  bucket: DigestReviewBucket;
  nextReviewAt: string | null;
  statusUpdatedAt: string | null;
  version: string;
  prompt: DigestPrompt | null;
}

export interface DigestUpcomingItem {
  id: string;
  slug: string;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  nextReviewAt: string;
}

export interface DigestLearningItem {
  id: string;
  slug: string;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
  activeSince: string;
  isStale: boolean;
}

export interface DigestTargetSuggestion {
  id: string;
  slug: string;
  title: string;
  roadmapSlug: string;
  roadmapTitle: string;
}

export interface DigestReadyOverview {
  kind: "ready";
  topics: DigestTopicOption[];
  activeTopic: DigestTopicOption | null;
  nowIso: string;
  dueCount: number;
  unscheduledCount: number;
  reviewableTotal: number;
  totalLessonsInScope: number;
  reviewItems: DigestReviewItem[];
  hasMoreCandidates?: boolean;
  nextUpcoming: DigestUpcomingItem | null;
  learningItems: DigestLearningItem[];
  suggestedTarget: DigestTargetSuggestion | null;
}

export interface DigestInvalidTopicOverview {
  kind: "invalid_topic";
  requestedTopicSlug: string;
  topics: DigestTopicOption[];
  nowIso: string;
}

export type DigestOverview = DigestReadyOverview | DigestInvalidTopicOverview;

export interface DigestReconcileSkipped {
  deleted: number;
  reviewed: number;
  movedOrInvalid: number;
  noPrompt: number;
}

export interface StoredDigestSession {
  v: 1 | 2;
  practice?: PracticeRound;
  ownerKey: string;
  topicScope: string;
  dayKey: string;
  startedAt: string;
  sessionSize: DigestSessionSize;
  previousIds?: string[];
  queueIds: string[];
  versions: Record<string, string>;
  index: number;
  revealed: boolean;
  viewedIds: string[];
  deferredIds: string[];
  phase: "active" | "summary";
}

export interface PracticeAttempt {
  questionId: string;
  revision: number;
  order: string[];
  // undefined = unanswered, null = opened the explanation first.
  first?: string | null;
  selected?: string | null;
}
export type PracticeRound = Record<string, PracticeAttempt>;
