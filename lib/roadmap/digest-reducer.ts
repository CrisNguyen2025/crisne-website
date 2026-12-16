import { reconcilePractice } from "./digest-practice";
import { parseUtcMs } from "./digest-order";
import type {
  DigestFacet,
  DigestGrade,
  DigestPendingReview,
  DigestReviewItem,
  DigestSchedule,
  PracticeRound,
  StoredDigestSession,
} from "./digest-types";

export interface DigestSessionState extends Omit<
  StoredDigestSession,
  "v" | "ownerKey" | "dayKey" | "startedAt" | "phase"
> {
  phase: "home" | "active" | "summary";
  startedAt: string | null;
  resumeNotice: string | null;
  lastAnnouncement: string;
}

export type DigestAction =
  | {
      type: "start";
      items: DigestReviewItem[];
      practice: PracticeRound;
      startedAt: string;
    }
  | { type: "choose"; lessonId: string; option: string | null }
  | { type: "reveal" }
  | { type: "set_grade"; grade: DigestGrade }
  | { type: "submit"; pending: DigestPendingReview }
  | { type: "recorded"; lessonId: string; schedule: DigestSchedule }
  | { type: "defer"; notice?: string }
  | { type: "undo" }
  | { type: "start_retry" }
  | { type: "next_retry" }
  | {
      type: "resume";
      session: StoredDigestSession;
      items: DigestReviewItem[];
      notice: string | null;
    }
  | { type: "reconcile"; items: DigestReviewItem[]; notice: string | null }
  | { type: "finish"; topicScope?: string }
  | { type: "clear_notice" };

const QUESTION_CHANGED = "Câu hỏi đã thay đổi.";

export function createInitialDigestState(
  topicScope: string
): DigestSessionState {
  return {
    phase: "home",
    topicScope,
    startedAt: null,
    previousIds: [],
    queueIds: [],
    index: 0,
    revealed: false,
    grade: "good",
    deferredIds: [],
    facets: {},
    practice: {},
    records: {},
    pending: null,
    retry: null,
    retried: false,
    resumeNotice: null,
    lastAnnouncement: "",
  };
}

export function currentLessonId(state: DigestSessionState): string | null {
  if (state.phase !== "active") return null;
  const id = state.retry
    ? state.retry.ids[state.retry.index]
    : state.queueIds[state.index];
  return id ?? null;
}

export function lapsedIds(state: DigestSessionState): string[] {
  return state.queueIds.filter((id) => state.records[id]?.outcome === "lapse");
}

/**
 * Bước hoàn tác kế tiếp: đóng đáp án chưa ghi, hoặc về bài liền trước.
 * null = không có gì để hoàn tác.
 */
export function undoTarget(
  state: DigestSessionState
): { index: number; lessonId: string; isAnswer: boolean } | null {
  if (state.retry || state.retried || state.pending || state.phase === "home")
    return null;
  const isAnswer = state.phase === "active" && state.revealed;
  const index = isAnswer ? state.index : state.index - 1;
  const lessonId = state.queueIds[index];
  return lessonId ? { index, lessonId, isAnswer } : null;
}

function clearAnswers(
  practice: PracticeRound,
  ids: readonly string[]
): PracticeRound {
  const next = { ...practice };
  for (const id of ids) {
    if (next[id]) next[id] = { ...next[id], selected: undefined };
  }
  return next;
}

function omit<T>(record: Record<string, T>, id: string): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => key !== id)
  );
}

function pick<T>(
  record: Record<string, T>,
  keep: (id: string) => boolean
): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([id]) => keep(id)));
}

function toSummary(state: DigestSessionState): DigestSessionState {
  return {
    ...state,
    phase: "summary",
    index: state.queueIds.length,
    revealed: false,
    lastAnnouncement: "Hết lượt ôn.",
  };
}

function toNextCard(state: DigestSessionState): DigestSessionState {
  const next: DigestSessionState = {
    ...state,
    index: state.index + 1,
    revealed: false,
    grade: "good",
    pending: null,
  };
  if (next.index >= next.queueIds.length) return toSummary(next);
  return {
    ...next,
    lastAnnouncement: `Bài ${next.index + 1} trên ${next.queueIds.length}.`,
  };
}

function toNextRetry(state: DigestSessionState): DigestSessionState {
  if (!state.retry) return state;
  const index = state.retry.index + 1;
  if (index >= state.retry.ids.length) {
    return toSummary({ ...state, retry: null, retried: true });
  }
  return {
    ...state,
    retry: { ...state.retry, index },
    revealed: false,
    lastAnnouncement: "Bài quên tiếp theo.",
  };
}

function handleStart(
  state: DigestSessionState,
  { items, practice, startedAt }: Extract<DigestAction, { type: "start" }>
): DigestSessionState {
  const queueIds = items.map((item) => item.id);
  if (queueIds.length === 0) return state;
  return {
    ...createInitialDigestState(state.topicScope),
    phase: "active",
    startedAt,
    previousIds:
      state.phase === "summary"
        ? [...state.previousIds, ...state.queueIds]
        : [],
    queueIds,
    practice,
    facets: Object.fromEntries(
      items.map((item) => [item.id, item.prompt?.facet ?? null])
    ),
    lastAnnouncement: `Bài 1 trên ${queueIds.length}.`,
  };
}

function handleChoose(
  state: DigestSessionState,
  { lessonId, option }: Extract<DigestAction, { type: "choose" }>
): DigestSessionState {
  const attempt = state.practice[lessonId];
  if (!attempt || state.revealed || currentLessonId(state) !== lessonId)
    return state;
  if (option !== null && !attempt.order.includes(option)) return state;
  return {
    ...state,
    practice: {
      ...state.practice,
      [lessonId]: { ...attempt, selected: option },
    },
    revealed: true,
    grade: "good",
    resumeNotice: null,
  };
}

function addRecord(
  state: DigestSessionState,
  after: DigestSchedule
): DigestSessionState {
  if (!state.pending) return state;
  const { lessonId, outcome, before } = state.pending;
  return toNextCard({
    ...state,
    records: { ...state.records, [lessonId]: { outcome, before, after } },
    resumeNotice: null,
  });
}

function handleDefer(
  state: DigestSessionState,
  notice: string | null
): DigestSessionState {
  const id = currentLessonId(state);
  if (!id) return state;
  if (state.retry) return toNextRetry(state);
  return toNextCard({
    ...state,
    deferredIds: [...state.deferredIds.filter((d) => d !== id), id],
    resumeNotice: notice,
  });
}

function handleUndo(state: DigestSessionState): DigestSessionState {
  const target = undoTarget(state);
  if (!target) return state;
  const { index, lessonId } = target;
  return {
    ...state,
    phase: "active",
    index,
    revealed: false,
    grade: "good",
    practice: clearAnswers(state.practice, [lessonId]),
    records: omit(state.records, lessonId),
    deferredIds: state.deferredIds.filter((id) => id !== lessonId),
    resumeNotice: null,
    lastAnnouncement: `Đã hoàn tác. Bài ${index + 1} trên ${state.queueIds.length}.`,
  };
}

function filterRetry(
  retry: DigestSessionState["retry"],
  isValid: (id: string) => boolean
): DigestSessionState["retry"] {
  if (!retry) return null;
  return {
    ids: retry.ids.filter(isValid),
    index: retry.ids.slice(0, retry.index).filter(isValid).length,
  };
}

/** Khớp phiên với dữ liệu vừa đọc lại từ server. */
function handleReconcile(
  state: DigestSessionState,
  items: DigestReviewItem[],
  notice: string | null
): DigestSessionState {
  if (state.phase === "home") return state;
  const byId = new Map(items.map((item) => [item.id, item]));
  const isValid = (id: string) => byId.has(id);
  const queueIds = state.queueIds.filter(isValid);
  if (queueIds.length === 0) {
    return {
      ...createInitialDigestState(state.topicScope),
      resumeNotice: notice ?? "Phiên ôn không còn bài nào.",
    };
  }

  const currentId = currentLessonId(state);
  const { kept, changed } = reconcilePractice(items, state.practice);
  const facets: Record<string, DigestFacet | null> = {};
  let isFacetChanged = false;
  for (const id of queueIds) {
    facets[id] = byId.get(id)?.prompt?.facet ?? null;
    isFacetChanged ||= facets[id] !== state.facets[id];
  }
  const isCurrentSame =
    currentId !== null &&
    isValid(currentId) &&
    facets[currentId] === state.facets[currentId] &&
    Boolean(state.practice[currentId]) === Boolean(kept[currentId]);

  const next: DigestSessionState = {
    ...state,
    queueIds,
    index: state.queueIds.slice(0, state.index).filter(isValid).length,
    revealed: state.revealed && isCurrentSame,
    deferredIds: state.deferredIds.filter(isValid),
    records: pick(state.records, isValid),
    practice: kept,
    facets,
    retry: filterRetry(state.retry, isValid),
    resumeNotice:
      changed || isFacetChanged
        ? QUESTION_CHANGED
        : (notice ?? state.resumeNotice),
  };

  if (next.retry) {
    return next.retry.index < next.retry.ids.length
      ? next
      : toSummary({ ...next, retry: null, retried: true });
  }
  const schedule = state.pending
    ? byId.get(state.pending.lessonId)?.schedule
    : undefined;
  if (
    state.pending &&
    schedule &&
    parseUtcMs(schedule.statusUpdatedAt) ===
      parseUtcMs(state.pending.reviewedAt)
  ) {
    return addRecord(next, schedule);
  }
  const settled = { ...next, pending: null };
  return settled.index >= queueIds.length ? toSummary(settled) : settled;
}

export function digestReducer(
  state: DigestSessionState,
  action: DigestAction
): DigestSessionState {
  switch (action.type) {
    case "start":
      return handleStart(state, action);
    case "choose":
      return handleChoose(state, action);
    case "reveal": {
      const id = currentLessonId(state);
      if (!id || state.revealed || state.practice[id]) return state;
      return { ...state, revealed: true, resumeNotice: null };
    }
    case "set_grade":
      return state.pending ? state : { ...state, grade: action.grade };
    case "submit":
      return currentLessonId(state) === action.pending.lessonId && !state.retry
        ? { ...state, pending: action.pending }
        : state;
    case "recorded":
      return state.pending?.lessonId === action.lessonId
        ? addRecord(state, action.schedule)
        : state;
    case "defer":
      return handleDefer(state, action.notice ?? null);
    case "undo":
      return handleUndo(state);
    case "start_retry": {
      const ids = lapsedIds(state);
      if (state.phase !== "summary" || ids.length === 0) return state;
      return {
        ...state,
        phase: "active",
        revealed: false,
        practice: clearAnswers(state.practice, ids),
        retry: { ids, index: 0 },
        lastAnnouncement: "Ôn lại bài quên, lịch giữ nguyên.",
      };
    }
    case "next_retry":
      return toNextRetry(state);
    case "resume": {
      const { session } = action;
      return handleReconcile(
        {
          ...createInitialDigestState(session.topicScope),
          phase: session.phase,
          startedAt: session.startedAt,
          previousIds: session.previousIds,
          queueIds: session.queueIds,
          index: session.index,
          revealed: session.revealed,
          grade: session.grade,
          deferredIds: session.deferredIds,
          facets: session.facets,
          practice: session.practice,
          records: session.records,
          pending: session.pending,
          retry: session.retry,
          retried: session.retried,
          lastAnnouncement: "Tiếp tục phiên ôn.",
        },
        action.items,
        action.notice
      );
    }
    case "reconcile":
      return handleReconcile(state, action.items, action.notice);
    case "finish":
      return {
        ...createInitialDigestState(action.topicScope ?? state.topicScope),
        lastAnnouncement: "Đã kết thúc phiên ôn.",
      };
    case "clear_notice":
      return { ...state, resumeNotice: null };
  }
}
