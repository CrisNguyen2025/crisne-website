import { reconcilePractice } from "./digest-practice";
import type {
  DigestSessionSize,
  PracticeRound,
  DigestReviewItem,
} from "./digest-types";

export interface DigestUndoSnapshot {
  phase: "active" | "summary";
  index: number;
  revealed: boolean;
  viewedIds: string[];
  deferredIds: string[];
}

export interface DigestSessionState {
  practice: PracticeRound;
  phase: "home" | "active" | "summary";
  topicScope: string;
  sessionSize: DigestSessionSize;
  startedAt: string | null;
  previousIds: string[];
  queueIds: string[];
  index: number;
  revealed: boolean;
  viewedIds: string[];
  deferredIds: string[];
  lastSnapshot: DigestUndoSnapshot | null;
  resumeNotice: string | null;
  lastAnnouncement: string;
  stepSeq: number;
}

export type DigestAction =
  | { type: "set_size"; size: DigestSessionSize }
  | {
      type: "start";
      practice?: PracticeRound;
      queueIds: string[];
      topicScope?: string;
      startedAt?: string;
    }
  | {
      type: "choose";
      lessonId: string;
      questionId: string;
      revision: number;
      option: string | null;
    }
  | { type: "reveal" }
  | { type: "advance" }
  | { type: "defer" }
  | { type: "retry_practice" }
  | { type: "undo" }
  | {
      type: "resume";
      practice?: PracticeRound;
      topicScope: string;
      sessionSize: DigestSessionSize;
      startedAt: string;
      previousIds?: string[];
      queueIds: string[];
      index: number;
      revealed: boolean;
      viewedIds: string[];
      deferredIds: string[];
      phase: "active" | "summary";
      notice?: string | null;
    }
  | {
      type: "reconcile_queue";
      validIds: string[];
      items?: DigestReviewItem[];
      notice?: string | null;
    }
  | { type: "finish"; topicScope?: string }
  | { type: "clear_notice" };

function uniqueIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

function createUndoSnapshot(
  state: DigestSessionState
): DigestUndoSnapshot | null {
  if (state.phase === "home") return null;
  return {
    phase: state.phase,
    index: state.index,
    revealed: state.revealed,
    viewedIds: [...state.viewedIds],
    deferredIds: [...state.deferredIds],
  };
}

function withAnnouncement(
  state: DigestSessionState,
  next: Omit<DigestSessionState, "stepSeq" | "lastAnnouncement">,
  announcement: string
): DigestSessionState {
  return {
    ...next,
    lastAnnouncement: announcement,
    stepSeq: state.stepSeq + 1,
  };
}

export function createInitialDigestState(
  topicScope: string,
  sessionSize: DigestSessionSize = 3
): DigestSessionState {
  return {
    phase: "home",
    practice: {},
    topicScope,
    sessionSize,
    startedAt: null,
    previousIds: [],
    queueIds: [],
    index: 0,
    revealed: false,
    viewedIds: [],
    deferredIds: [],
    lastSnapshot: null,
    resumeNotice: null,
    lastAnnouncement: "",
    stepSeq: 0,
  };
}

export function resolveSwipeAction(
  revealed: boolean,
  direction: "left" | "right"
): "reveal" | "advance" | "defer" {
  if (direction === "left") return "defer";
  return revealed ? "advance" : "reveal";
}

function handleStart(
  state: DigestSessionState,
  action: Extract<DigestAction, { type: "start" }>
): DigestSessionState {
  const queueIds = uniqueIds(action.queueIds);
  const topicScope = action.topicScope ?? state.topicScope;
  if (queueIds.length === 0) {
    return withAnnouncement(
      state,
      {
        ...state,
        phase: "home",
        topicScope,
        previousIds: [],
        queueIds: [],
        index: 0,
        revealed: false,
        viewedIds: [],
        deferredIds: [],
        lastSnapshot: null,
        startedAt: null,
        resumeNotice: "Chưa có bài nào có đoạn trích hợp lệ để ôn nhẩm.",
      },
      "Chưa có bài hợp lệ để ôn nhẩm."
    );
  }

  return withAnnouncement(
    state,
    {
      phase: "active",
      practice: action.practice ?? {},
      topicScope,
      sessionSize: state.sessionSize,
      previousIds:
        state.phase === "summary" && state.topicScope === topicScope
          ? uniqueIds([...state.previousIds, ...state.queueIds])
          : [],
      startedAt: action.startedAt ?? new Date().toISOString(),
      queueIds,
      index: 0,
      revealed: false,
      viewedIds: [],
      deferredIds: [],
      lastSnapshot: null,
      resumeNotice: null,
    },
    `Bắt đầu lượt ôn ${queueIds.length} bài. Bài 1/${queueIds.length}.`
  );
}

function handleStepMove(
  state: DigestSessionState,
  kind: "advance" | "defer"
): DigestSessionState {
  if (state.phase !== "active") return state;
  if (kind === "advance" && !state.revealed) return state;

  const currentId = state.queueIds[state.index];
  if (!currentId) return state;
  if (kind === "defer" && state.revealed && state.practice[currentId])
    return state;

  const snapshot = createUndoSnapshot(state);
  const viewedIds =
    kind === "advance"
      ? uniqueIds([...state.viewedIds, currentId])
      : state.viewedIds.filter((id) => id !== currentId);
  const deferredIds =
    kind === "defer"
      ? uniqueIds([...state.deferredIds, currentId])
      : state.deferredIds.filter((id) => id !== currentId);

  const nextIndex = state.index + 1;
  const reachedEnd = nextIndex >= state.queueIds.length;
  const actionLabel = kind === "advance" ? "Đã xem bài" : "Đã để sau bài";

  if (reachedEnd) {
    return withAnnouncement(
      state,
      {
        ...state,
        phase: "summary",
        index: state.queueIds.length,
        revealed: false,
        viewedIds,
        deferredIds,
        lastSnapshot: snapshot,
        resumeNotice: null,
      },
      `${actionLabel}. Kết thúc lượt: đã xem ${viewedIds.length}/${state.queueIds.length}, để sau ${deferredIds.length}.`
    );
  }

  return withAnnouncement(
    state,
    {
      ...state,
      phase: "active",
      index: nextIndex,
      revealed: false,
      viewedIds,
      deferredIds,
      lastSnapshot: snapshot,
      resumeNotice: null,
    },
    `${actionLabel}. Chuyển sang bài ${nextIndex + 1}/${state.queueIds.length}.`
  );
}

function handleUndo(state: DigestSessionState): DigestSessionState {
  const snap = state.lastSnapshot;
  if (!snap || state.queueIds.length === 0) return state;

  const clampedIndex = Math.min(
    Math.max(0, snap.index),
    state.queueIds.length - 1
  );
  return withAnnouncement(
    state,
    {
      ...state,
      phase: snap.phase,
      index: clampedIndex,
      revealed: snap.revealed,
      viewedIds: [...snap.viewedIds],
      deferredIds: [...snap.deferredIds],
      lastSnapshot: null,
      resumeNotice: null,
    },
    `Đã hoàn tác về bài ${clampedIndex + 1}/${state.queueIds.length}.`
  );
}

function handleResume(
  state: DigestSessionState,
  action: Extract<DigestAction, { type: "resume" }>
): DigestSessionState {
  const queueIds = uniqueIds(action.queueIds);
  if (queueIds.length === 0) {
    return {
      ...createInitialDigestState(action.topicScope, action.sessionSize),
      resumeNotice: action.notice ?? null,
    };
  }

  const queueSet = new Set(queueIds);
  const deferredIds = uniqueIds(action.deferredIds).filter((id) =>
    queueSet.has(id)
  );
  const deferredSet = new Set(deferredIds);
  const viewedIds = uniqueIds(action.viewedIds).filter(
    (id) => queueSet.has(id) && !deferredSet.has(id)
  );
  const rawIndex = Math.max(0, action.index);
  const isSummary = action.phase === "summary" || rawIndex >= queueIds.length;
  const phase = isSummary ? "summary" : "active";
  const index = isSummary
    ? queueIds.length
    : Math.min(rawIndex, queueIds.length - 1);
  const revealed = phase === "active" ? action.revealed : false;
  const announcement =
    phase === "summary"
      ? `Khôi phục tổng kết lượt ôn: đã xem ${viewedIds.length}/${queueIds.length}.`
      : `Tiếp tục phiên ôn ở bài ${index + 1}/${queueIds.length}.`;

  return withAnnouncement(
    state,
    {
      phase,
      practice: action.practice ?? {},
      topicScope: action.topicScope,
      sessionSize: action.sessionSize,
      previousIds: uniqueIds(action.previousIds ?? []),
      startedAt: action.startedAt,
      queueIds,
      index,
      revealed,
      viewedIds,
      deferredIds,
      lastSnapshot: null,
      resumeNotice: action.notice ?? null,
    },
    announcement
  );
}

function handleReconcileQueue(
  state: DigestSessionState,
  action: Extract<DigestAction, { type: "reconcile_queue" }>
): DigestSessionState {
  if (state.phase === "home") return state;
  const validSet = new Set(action.validIds);
  const nextQueue = state.queueIds.filter((id) => validSet.has(id));
  if (nextQueue.length === 0) {
    return withAnnouncement(
      state,
      {
        ...createInitialDigestState(state.topicScope, state.sessionSize),
        resumeNotice: action.notice ?? null,
      },
      action.notice ?? "Phiên ôn hiện tại không còn bài hợp lệ."
    );
  }

  const lastSnapshot =
    nextQueue.length === state.queueIds.length ? state.lastSnapshot : null;
  const nextViewed = state.viewedIds.filter((id) => validSet.has(id));
  const nextDeferred = state.deferredIds.filter((id) => validSet.has(id));

  if (state.phase === "summary") {
    return withAnnouncement(
      state,
      {
        ...state,
        queueIds: nextQueue,
        index: nextQueue.length,
        revealed: false,
        viewedIds: nextViewed,
        deferredIds: nextDeferred,
        lastSnapshot,
        resumeNotice: action.notice ?? state.resumeNotice,
      },
      action.notice ?? state.lastAnnouncement
    );
  }

  const currentId = state.queueIds[state.index];
  const keptIndex = currentId ? nextQueue.indexOf(currentId) : -1;
  if (keptIndex >= 0) {
    return {
      ...state,
      queueIds: nextQueue,
      index: keptIndex,
      viewedIds: nextViewed,
      deferredIds: nextDeferred,
      lastSnapshot,
      resumeNotice: action.notice ?? state.resumeNotice,
    };
  }

  const survivedBefore = state.queueIds
    .slice(0, state.index)
    .filter((id) => validSet.has(id)).length;
  if (survivedBefore >= nextQueue.length) {
    return withAnnouncement(
      state,
      {
        ...state,
        phase: "summary",
        queueIds: nextQueue,
        index: nextQueue.length,
        revealed: false,
        viewedIds: nextViewed,
        deferredIds: nextDeferred,
        lastSnapshot: null,
        resumeNotice: action.notice ?? state.resumeNotice,
      },
      action.notice ?? "Đã hoàn tất các bài còn lại trong phiên."
    );
  }

  return withAnnouncement(
    state,
    {
      ...state,
      phase: "active",
      queueIds: nextQueue,
      index: survivedBefore,
      revealed: false,
      viewedIds: nextViewed,
      deferredIds: nextDeferred,
      lastSnapshot: null,
      resumeNotice: action.notice ?? state.resumeNotice,
    },
    action.notice ??
      `Chuyển sang bài ${survivedBefore + 1}/${nextQueue.length}.`
  );
}

function chooseOption(
  state: DigestSessionState,
  action: Extract<DigestAction, { type: "choose" }>
) {
  const { lessonId, questionId, revision, option } = action;
  if (
    state.phase !== "active" ||
    state.revealed ||
    state.queueIds[state.index] !== lessonId
  )
    return state;
  const attempt = state.practice[lessonId];
  if (
    !attempt ||
    questionId !== attempt.questionId ||
    revision !== attempt.revision
  )
    return state;
  if (option !== null && !attempt.order.includes(option)) return state;
  const first = attempt.first === undefined ? option : attempt.first;
  return withAnnouncement(
    state,
    {
      ...state,
      practice: {
        ...state.practice,
        [lessonId]: { ...attempt, first, selected: option },
      },
      revealed: true,
      lastSnapshot: createUndoSnapshot(state),
    },
    "Đã mở lời giải."
  );
}

function reconcileRound(
  state: DigestSessionState,
  action: Extract<DigestAction, { type: "reconcile_queue" }>
) {
  const next = handleReconcileQueue(state, action);
  if (!action.items || next.phase === "home") return next;
  const { kept, changed } = reconcilePractice(action.items, state.practice);
  if (!changed) return { ...next, practice: kept };
  const id = next.queueIds[next.index];
  return {
    ...next,
    practice: kept,
    lastSnapshot: null,
    revealed: state.practice[id] && !kept[id] ? false : next.revealed,
    resumeNotice: "Câu hỏi đã thay đổi. Bài này chuyển về ôn nhẩm.",
  };
}

export function digestReducer(
  state: DigestSessionState,
  action: DigestAction
): DigestSessionState {
  switch (action.type) {
    case "set_size":
      return { ...state, sessionSize: action.size };
    case "start":
      return handleStart(state, action);
    case "choose":
      return chooseOption(state, action);
    case "reveal": {
      if (state.practice[state.queueIds[state.index]]) return state;
      if (state.phase !== "active" || state.revealed) return state;
      return withAnnouncement(
        state,
        {
          ...state,
          revealed: true,
          lastSnapshot: createUndoSnapshot(state),
          resumeNotice: null,
        },
        "Đã mở đoạn gốc."
      );
    }
    case "advance":
      return handleStepMove(state, "advance");
    case "defer":
      return handleStepMove(state, "defer");
    case "retry_practice":
      if (
        state.phase !== "active" ||
        !state.revealed ||
        !state.practice[state.queueIds[state.index]]
      )
        return state;
      return withAnnouncement(
        state,
        { ...state, revealed: false, lastSnapshot: null },
        "Luyện lại câu này."
      );
    case "undo":
      return handleUndo(state);
    case "resume":
      return handleResume(state, action);
    case "reconcile_queue":
      return reconcileRound(state, action);
    case "finish":
      return {
        ...createInitialDigestState(
          action.topicScope ?? state.topicScope,
          state.sessionSize
        ),
        lastAnnouncement: "Đã kết thúc phiên ôn nhẩm.",
        stepSeq: state.stepSeq + 1,
      };
    case "clear_notice":
      return state.resumeNotice === null
        ? state
        : { ...state, resumeNotice: null };
  }
}
