"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  loadDigestOverviewAction,
  reconcileDigestSessionAction,
  recordDigestReviewAction,
  undoDigestReviewAction,
} from "@/app/digest/actions";
import {
  clearDigestSession,
  loadDigestSession,
  saveDigestSession,
} from "@/hooks/use-digest-session-storage";
import { formatLocalDateKey } from "@/lib/roadmap/digest-order";
import { pinnedQuestions, prepareRound } from "@/lib/roadmap/digest-practice";
import {
  createInitialDigestState,
  currentLessonId,
  digestReducer,
  undoTarget,
  type DigestSessionState,
} from "@/lib/roadmap/digest-reducer";
import {
  DIGEST_ALL_TOPICS,
  DIGEST_SESSION_SIZE,
  type DigestGrade,
  type DigestOverview,
  type DigestPendingReview,
  type DigestReconcileSkipped,
  type DigestReviewItem,
  type DigestReviewOutcome,
  type DigestSchedule,
  type StoredDigestSession,
} from "@/lib/roadmap/digest-types";
import { DIGEST_PATH } from "@/lib/roadmap/paths";

export interface DigestWorkspaceProps {
  ownerKey: string;
  initialTopicSlug?: string;
  initialOverview: DigestOverview | null;
  initialError: string | null;
}

type CardsById = Record<string, DigestReviewItem>;

const RESUME_ERROR = "Không thể kiểm tra lại phiên ôn.";

function formatReconcileNotice(skipped: DigestReconcileSkipped): string | null {
  const parts = [
    [skipped.deleted, "bài đã xoá"],
    [skipped.reviewed, "bài đã ôn nơi khác"],
    [skipped.movedOrInvalid, "bài đổi phạm vi"],
    [skipped.noPrompt, "bài thiếu trích đoạn"],
  ]
    .filter(([count]) => Number(count) > 0)
    .map(([count, label]) => `${count} ${label}`);
  return parts.length > 0 ? `Đã bỏ qua ${parts.join(", ")}.` : null;
}

const toCards = (items: DigestReviewItem[]): CardsById =>
  Object.fromEntries(items.map((item) => [item.id, item]));

const toTopicSlug = (scope: string) =>
  scope === DIGEST_ALL_TOPICS ? undefined : scope;

const toDigestUrl = (scope: string) => {
  const slug = toTopicSlug(scope);
  return slug
    ? `${DIGEST_PATH}?topic=${encodeURIComponent(slug)}`
    : DIGEST_PATH;
};

function toReconcileInput(session: {
  queueIds: string[];
  practice: DigestSessionState["practice"];
  facets: DigestSessionState["facets"];
  records: DigestSessionState["records"];
  pending: DigestPendingReview | null;
  topicScope: string;
  startedAt: string | null;
}) {
  return {
    ids: session.queueIds,
    pins: pinnedQuestions(session.practice),
    facets: session.facets,
    recordedIds: [
      ...Object.keys(session.records),
      ...(session.pending ? [session.pending.lessonId] : []),
    ],
    topicSlug: toTopicSlug(session.topicScope),
    startedAt: session.startedAt ?? undefined,
  };
}

type ActionFailure =
  | { ok: false; unauthorized: true }
  | { ok: false; unauthorized: false; error: string };

/** Hết quyền, hoặc trình duyệt đã đăng nhập bằng Owner khác. */
const isWrongOwner = (
  res: { ok: true; ownerKey: string } | ActionFailure | null,
  ownerKey: string
) => Boolean(res && (res.ok ? res.ownerKey !== ownerKey : res.unauthorized));

const errorOf = (res: { ok: true } | ActionFailure | null, fallback: string) =>
  res && "error" in res ? res.error : fallback;

/** Phiên ôn: tải danh sách, khớp lại khi quay về, ghi và hoàn tác lịch. */
export function useDigestWorkspace({
  ownerKey,
  initialTopicSlug,
  initialOverview,
  initialError,
}: DigestWorkspaceProps) {
  const router = useRouter();
  const initialScope =
    initialTopicSlug?.trim().toLowerCase() || DIGEST_ALL_TOPICS;
  const [overview, setOverview] = useState(initialOverview);
  const [error, setError] = useState(initialError);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [cardsById, setCardsById] = useState<CardsById>(() =>
    initialOverview?.kind === "ready"
      ? toCards(initialOverview.reviewItems)
      : {}
  );
  const [state, dispatch] = useReducer(
    digestReducer,
    initialScope,
    createInitialDigestState
  );
  const [now, setNow] = useState(() =>
    initialOverview ? new Date(initialOverview.nowIso) : new Date()
  );
  const [isLoading, startTransition] = useTransition();
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Đang ghi: chặn bấm hai lần, và bỏ kết quả đọc lại bắt đầu trước lần ghi
  const isBusyRef = useRef(false);
  const writeCountRef = useRef(0);

  const handleUnauthorized = useCallback(
    (topicScope: string) => {
      clearDigestSession();
      dispatch({ type: "finish", topicScope });
      router.replace(
        `/login?callbackUrl=${encodeURIComponent(toDigestUrl(topicScope))}`
      );
    },
    [router]
  );

  const fetchOverview = useCallback(
    async (scope: string, excludeIds?: string[]) => {
      const res = await loadDigestOverviewAction({
        topicSlug: toTopicSlug(scope),
        excludeIds,
      }).catch(() => null);
      if (isWrongOwner(res, ownerKey)) {
        handleUnauthorized(scope);
        return null;
      }
      if (!res?.ok) {
        setError(errorOf(res, "Không thể tải danh sách ôn tập."));
        return null;
      }
      const next = res.overview;
      setError(null);
      setOverview(next);
      setNow(new Date(next.nowIso));
      if (next.kind !== "ready") return null;
      // Giữ nguyên câu hỏi đã ghim của lượt đang ôn
      setCardsById((prev) => ({ ...toCards(next.reviewItems), ...prev }));
      return next;
    },
    [handleUnauthorized, ownerKey]
  );

  const refreshHome = useCallback(
    (scope: string) => {
      setOverview(null);
      setCardsById({});
      startTransition(async () => {
        await fetchOverview(scope);
      });
    },
    [fetchOverview]
  );

  /** Đọc lại các bài của phiên. `saved` là phiên lấy từ sessionStorage, còn lại là phiên đang mở. */
  const reconcile = useCallback(
    (session: DigestSessionState, saved: StoredDigestSession | null) => {
      if (isBusyRef.current || session.queueIds.length === 0) return;
      const writeCount = writeCountRef.current;
      startTransition(async () => {
        const res = await reconcileDigestSessionAction(
          toReconcileInput(session)
        ).catch(() => null);
        if (writeCount !== writeCountRef.current) return;
        if (isWrongOwner(res, ownerKey)) {
          handleUnauthorized(session.topicScope);
          return;
        }
        if (!res?.ok) {
          // Giữ phiên trong sessionStorage để thử lại, nhưng không hiện câu chưa kiểm
          setCardsById({});
          dispatch({ type: "finish", topicScope: session.topicScope });
          setResumeError(RESUME_ERROR);
          return;
        }
        setResumeError(null);
        setSaveError(null);
        const { items } = res;
        const notice = formatReconcileNotice(res.skipped);
        dispatch(
          saved
            ? { type: "resume", session: saved, items, notice }
            : { type: "reconcile", items, notice }
        );
        if (items.length === 0) {
          clearDigestSession();
          refreshHome(session.topicScope);
          return;
        }
        setCardsById((prev) => ({ ...prev, ...toCards(items) }));
        if (items.length !== session.queueIds.length) {
          const dropped = new Set(session.queueIds);
          for (const item of items) dropped.delete(item.id);
          setCardsById((prev) =>
            Object.fromEntries(
              Object.entries(prev).filter(([id]) => !dropped.has(id))
            )
          );
          await fetchOverview(session.topicScope, session.previousIds);
        }
      });
    },
    [fetchOverview, handleUnauthorized, ownerKey, refreshHome]
  );

  const resumeSaved = useCallback(
    (topicScope: string) => {
      const saved = loadDigestSession(
        ownerKey,
        topicScope,
        formatLocalDateKey(new Date())
      );
      if (saved)
        reconcile({ ...createInitialDigestState(topicScope), ...saved }, saved);
    },
    [ownerKey, reconcile]
  );

  useEffect(() => {
    resumeSaved(initialScope);
  }, [initialScope, resumeSaved]);

  useEffect(() => {
    const { phase, startedAt } = state;
    if (phase === "home" || !startedAt) return;
    saveDigestSession({
      v: 3,
      ownerKey,
      dayKey: formatLocalDateKey(new Date()),
      phase,
      startedAt,
      topicScope: state.topicScope,
      previousIds: state.previousIds,
      queueIds: state.queueIds,
      index: state.index,
      revealed: state.revealed,
      grade: state.grade,
      deferredIds: state.deferredIds,
      facets: state.facets,
      practice: state.practice,
      records: state.records,
      pending: state.pending,
      retry: state.retry,
      retried: state.retried,
    });
  }, [ownerKey, state]);

  useEffect(() => {
    const isHome = state.phase === "home";
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      if (isHome) refreshHome(state.topicScope);
      else reconcile(state, null);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !isHome)
        reconcile(state, null);
    };
    const onRoadmapUpdated = () => {
      if (isHome) refreshHome(state.topicScope);
      else reconcile(state, null);
    };
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("roadmap:updated", onRoadmapUpdated);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("roadmap:updated", onRoadmapUpdated);
    };
  }, [reconcile, refreshHome, state]);

  const handleFinish = () => {
    if (isBusyRef.current) return;
    clearDigestSession();
    setSaveError(null);
    dispatch({ type: "finish" });
    refreshHome(state.topicScope);
  };

  const handleSelectTopic = (slug: string | null) => {
    const scope = slug?.trim().toLowerCase() || DIGEST_ALL_TOPICS;
    clearDigestSession();
    setResumeError(null);
    dispatch({ type: "finish", topicScope: scope });
    router.replace(toDigestUrl(scope));
    refreshHome(scope);
  };

  const readyOverview = overview?.kind === "ready" ? overview : null;
  const candidates = useMemo(() => {
    const used = new Set([...state.previousIds, ...state.queueIds]);
    return (readyOverview?.reviewItems ?? []).filter(
      (item) => item.prompt !== null && !used.has(item.id)
    );
  }, [readyOverview, state.previousIds, state.queueIds]);
  const planned = candidates.slice(0, DIGEST_SESSION_SIZE);
  const hasMore = Boolean(readyOverview?.hasMoreCandidates);

  const startBatch = (items: DigestReviewItem[]) => {
    if (items.length === 0) return;
    setCardsById((prev) => ({ ...prev, ...toCards(items) }));
    dispatch({
      type: "start",
      items,
      practice: prepareRound(items),
      startedAt: new Date().toISOString(),
    });
  };

  const handleStart = () => {
    if (planned.length > 0 && !error) {
      startBatch(planned);
      return;
    }
    startTransition(async () => {
      const used = new Set([
        ...state.previousIds,
        ...state.queueIds,
        ...(readyOverview?.reviewItems ?? []).map((item) => item.id),
      ]);
      const next = await fetchOverview(state.topicScope, [...used]);
      startBatch(
        (next?.reviewItems ?? [])
          .filter((item) => item.prompt && !used.has(item.id))
          .slice(0, DIGEST_SESSION_SIZE)
      );
    });
  };

  /** Lịch trong DB vừa đổi: cập nhật thẻ và số bài mỗi bậc. */
  const applySchedule = (lessonId: string, schedule: DigestSchedule) => {
    setCardsById((prev) =>
      prev[lessonId]
        ? { ...prev, [lessonId]: { ...prev[lessonId], schedule } }
        : prev
    );
    setOverview((prev) =>
      prev?.kind === "ready"
        ? {
            ...prev,
            knownIntervals: prev.knownIntervals.map((entry) =>
              entry.id === lessonId
                ? {
                    id: lessonId,
                    reviewIntervalDays: schedule.reviewIntervalDays,
                  }
                : entry
            ),
          }
        : prev
    );
  };

  /** Gọi một action ghi lịch. Trả null khi chưa biết kết quả, lỗi đã được hiện. */
  const runSave = async (
    save: () => ReturnType<typeof recordDigestReviewAction>
  ) => {
    if (isBusyRef.current) return null;
    isBusyRef.current = true;
    writeCountRef.current += 1;
    setIsSaving(true);
    setSaveError(null);
    const res = await save().catch(() => null);
    isBusyRef.current = false;
    setIsSaving(false);
    if (isWrongOwner(res, ownerKey)) {
      handleUnauthorized(state.topicScope);
      return null;
    }
    if (!res?.ok) {
      setSaveError(errorOf(res, "Chưa lưu được lịch ôn. Thử lại."));
      return null;
    }
    return res.result;
  };

  const currentId = currentLessonId(state);
  const activeCard = currentId ? (cardsById[currentId] ?? null) : null;

  const handleSubmit = async (outcome: DigestReviewOutcome) => {
    if (!activeCard || isBusyRef.current) return;
    if (state.retry) {
      dispatch({ type: "next_retry" });
      return;
    }
    const pending: DigestPendingReview = state.pending ?? {
      lessonId: activeCard.id,
      facet: state.facets[activeCard.id] ?? null,
      outcome,
      reviewedAt: new Date().toISOString(),
      before: activeCard.schedule,
    };
    dispatch({ type: "submit", pending });
    const result = await runSave(() => recordDigestReviewAction(pending));
    if (!result) return;
    if (result.kind === "ok") {
      applySchedule(pending.lessonId, result.schedule);
      dispatch({
        type: "recorded",
        lessonId: pending.lessonId,
        schedule: result.schedule,
      });
      return;
    }
    if (result.kind === "conflict")
      applySchedule(pending.lessonId, result.schedule);
    dispatch({
      type: "defer",
      notice: {
        conflict: "Bài này đã ôn ở nơi khác, lịch giữ nguyên.",
        unavailable: "Bài này không còn trong danh sách ôn.",
        invalid_time: "Lần chấm này quá cũ nên không ghi lịch.",
      }[result.kind],
    });
  };

  const undo = undoTarget(state);
  const handleUndo = async () => {
    if (!undo || isBusyRef.current) return;
    const record = state.records[undo.lessonId];
    if (record) {
      const result = await runSave(() =>
        undoDigestReviewAction({
          lessonId: undo.lessonId,
          before: record.before,
          after: record.after,
        })
      );
      if (!result) return;
      if (result.kind !== "ok") {
        setSaveError("Lịch bài này đã đổi ở nơi khác, không hoàn tác được.");
        return;
      }
      applySchedule(undo.lessonId, result.schedule);
    }
    setSaveError(null);
    dispatch({ type: "undo" });
  };

  return {
    state,
    overview,
    readyOverview,
    cardsById,
    activeCard,
    planned,
    hasMore,
    now,
    error,
    resumeError,
    saveError,
    isLoading,
    isSaving,
    canUndo: undo !== null,
    start: handleStart,
    submit: handleSubmit,
    undo: handleUndo,
    finish: handleFinish,
    selectTopic: handleSelectTopic,
    reload: () => refreshHome(state.topicScope),
    resume: () => resumeSaved(state.topicScope),
    discardSaved: () => {
      clearDigestSession();
      setResumeError(null);
      refreshHome(state.topicScope);
    },
    choose: (lessonId: string, option: string | null) => {
      setNow(new Date());
      dispatch({ type: "choose", lessonId, option });
    },
    reveal: () => {
      setNow(new Date());
      dispatch({ type: "reveal" });
    },
    setGrade: (grade: DigestGrade) => dispatch({ type: "set_grade", grade }),
    defer: () => dispatch({ type: "defer" }),
    startRetry: () => dispatch({ type: "start_retry" }),
    clearNotice: () => dispatch({ type: "clear_notice" }),
  };
}
