import type { PracticeQuestion } from "@/packages/cgent-mcp/src/practice-contract";
import type { FsrsReviewOutcome } from "./fsrs";

export const DIGEST_ALL_TOPICS = "__all__";
export const DIGEST_REVIEW_FETCH_LIMIT = 24;
export const DIGEST_MAX_EXCLUDE_IDS = 500;
export const DIGEST_SESSION_SIZE = 3;

export type DigestFacet = "overview" | "mechanism" | "practice" | "limits";
export type DigestReviewOutcome = FsrsReviewOutcome;
export type DigestGrade = Exclude<DigestReviewOutcome, "lapse">;
export type DigestReviewBucket = "due" | "unscheduled";

export type DigestBlock =
  | { kind: "text"; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "code"; text: string }
  | { kind: "table"; header: string[]; rows: string[][] };

export interface DigestPrompt {
  // null = không nhận ra mặt nào, dùng đoạn đầu bài
  facet: DigestFacet | null;
  question: string;
  blocks: DigestBlock[];
  anchor: string | null;
  truncated: boolean;
}

/** Lịch ôn Owner-only của một Lesson (ADR-0025, ADR-0036). Mốc thời gian là ISO. */
export interface DigestSchedule {
  reviewIntervalDays: number | null;
  easeScore: number | null;
  nextReviewAt: string | null;
  statusUpdatedAt: string | null;
  reviewFacet: string | null;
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
  schedule: DigestSchedule;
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

export interface DigestKnownInterval {
  id: string;
  reviewIntervalDays: number | null;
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
  knownIntervals: DigestKnownInterval[];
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

export interface DigestReviewRecord {
  outcome: DigestReviewOutcome;
  before: DigestSchedule;
  after: DigestSchedule;
}

/** Một lần chấm đã gửi mà chưa biết kết quả. Thử lại phải giữ nguyên `reviewedAt`. */
export interface DigestPendingReview {
  lessonId: string;
  facet: DigestFacet | null;
  outcome: DigestReviewOutcome;
  reviewedAt: string;
  before: DigestSchedule;
}

export interface DigestRetryRound {
  ids: string[];
  index: number;
}

/** Chỉ id, số và mốc thời gian. Không lưu tên hay nội dung Lesson. */
export interface StoredDigestSession {
  v: 3;
  ownerKey: string;
  topicScope: string;
  dayKey: string;
  startedAt: string;
  previousIds: string[];
  queueIds: string[];
  index: number;
  revealed: boolean;
  grade: DigestGrade;
  deferredIds: string[];
  facets: Record<string, DigestFacet | null>;
  practice: PracticeRound;
  records: Record<string, DigestReviewRecord>;
  pending: DigestPendingReview | null;
  retry: DigestRetryRound | null;
  retried: boolean;
  phase: "active" | "summary";
}

export interface PracticeAttempt {
  questionId: string;
  revision: number;
  order: string[];
  // undefined = chưa trả lời, null = "Không nhớ"
  selected?: string | null;
}
export type PracticeRound = Record<string, PracticeAttempt>;
