"use client";

import React, {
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
} from "@/app/digest/actions";
import {
  clearDigestSession,
  loadDigestSession,
  loadDigestSessionSize,
  saveDigestSession,
  saveDigestSessionSize,
} from "@/hooks/use-digest-session-storage";
import type { DigestSwipeDirection } from "@/hooks/use-digest-swipe";
import { formatLocalDateKey } from "@/lib/roadmap/digest-order";
import {
  createInitialDigestState,
  digestReducer,
  resolveSwipeAction,
} from "@/lib/roadmap/digest-reducer";
import {
  DIGEST_ALL_TOPICS,
  type DigestOverview,
  type DigestReconcileSkipped,
  type DigestReviewItem,
  type DigestSessionSize,
  type StoredDigestSession,
} from "@/lib/roadmap/digest-types";
import { DIGEST_PATH, lessonPath } from "@/lib/roadmap/paths";
import { DigestSessionView } from "./DigestSessionView";
import { DigestSessionMenuSheet, DigestTopicSheet } from "./DigestSheets";
import { DigestSummaryView } from "./DigestSummaryView";
import { DigestTodayView } from "./DigestTodayView";

interface DigestWorkspaceProps {
  ownerKey: string;
  initialTopicSlug?: string;
  initialOverview: DigestOverview | null;
  initialError: string | null;
}

function formatReconcileNotice(skipped: DigestReconcileSkipped): string | null {
  const parts: string[] = [];
  if (skipped.deleted > 0) parts.push(`${skipped.deleted} bài đã xoá`);
  if (skipped.reviewed > 0)
    parts.push(`${skipped.reviewed} bài đã ôn nơi khác`);
  if (skipped.movedOrInvalid > 0)
    parts.push(`${skipped.movedOrInvalid} bài đổi phạm vi`);
  if (skipped.noPrompt > 0)
    parts.push(`${skipped.noPrompt} bài thiếu trích đoạn`);
  if (parts.length === 0) return null;
  return `Đã bỏ qua ${parts.join(", ")}.`;
}

function buildCardsMap(
  items: DigestReviewItem[]
): Record<string, DigestReviewItem> {
  const map: Record<string, DigestReviewItem> = {};
  for (const item of items) {
    map[item.id] = item;
  }
  return map;
}

function resolveResumedCursor(
  saved: StoredDigestSession,
  validIds: string[]
): { index: number; revealed: boolean } {
  if (saved.phase === "summary") {
    return { index: validIds.length, revealed: false };
  }
  const currentId = saved.queueIds[saved.index];
  const keptIndex = currentId ? validIds.indexOf(currentId) : -1;
  if (keptIndex >= 0) {
    return { index: keptIndex, revealed: saved.revealed };
  }
  const validSet = new Set(validIds);
  const survivedBefore = saved.queueIds
    .slice(0, Math.max(0, saved.index))
    .filter((id) => validSet.has(id)).length;
  return { index: survivedBefore, revealed: false };
}

function shouldRefreshOnResume(
  notice: string | null,
  validCount: number,
  savedCount: number,
  previousCount: number,
  initialOverview: DigestOverview | null
): boolean {
  if (notice || validCount !== savedCount) return true;
  return (
    previousCount > 0 &&
    initialOverview?.kind === "ready" &&
    Boolean(initialOverview.hasMoreCandidates)
  );
}

function collectPromptlessIds(
  cardsById: Record<string, DigestReviewItem>,
  topicScope: string
): string[] {
  const ids: string[] = [];
  for (const card of Object.values(cardsById)) {
    if (card.prompt !== null) continue;
    if (
      topicScope !== DIGEST_ALL_TOPICS &&
      card.roadmapSlug.toLowerCase() !== topicScope
    ) {
      continue;
    }
    ids.push(card.id);
  }
  return ids;
}

export function DigestWorkspace({
  ownerKey,
  initialTopicSlug,
  initialOverview,
  initialError,
}: DigestWorkspaceProps) {
  const router = useRouter();
  const initialScope =
    initialTopicSlug?.trim().toLowerCase() || DIGEST_ALL_TOPICS;

  const [overview, setOverview] = useState<DigestOverview | null>(
    initialOverview
  );
  const [error, setError] = useState<string | null>(initialError);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [cardsById, setCardsById] = useState<Record<string, DigestReviewItem>>(
    () =>
      initialOverview?.kind === "ready"
        ? buildCardsMap(initialOverview.reviewItems)
        : {}
  );
  const [state, dispatch] = useReducer(digestReducer, initialScope, (scope) =>
    createInitialDigestState(scope, 3)
  );
  const [isPending, startTransition] = useTransition();
  const [isTopicSheetOpen, setIsTopicSheetOpen] = useState(false);
  const [isSessionMenuOpen, setIsSessionMenuOpen] = useState(false);
  const [hasSeenSwipeHint, setHasSeenSwipeHint] = useState(false);
  const [enterDirection, setEnterDirection] = useState<
    "left" | "right" | "none"
  >("none");
  const initialOverviewRef = useRef(initialOverview);

  useEffect(() => {
    initialOverviewRef.current = initialOverview;
  }, [initialOverview]);

  const handleUnauthorized = useCallback(
    (topicScope: string) => {
      clearDigestSession();
      dispatch({ type: "finish", topicScope });
      const callbackUrl =
        topicScope !== DIGEST_ALL_TOPICS
          ? `${DIGEST_PATH}?topic=${encodeURIComponent(topicScope)}`
          : DIGEST_PATH;
      router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
    },
    [router]
  );

  const fetchOverview = useCallback(
    async (scope: string, excludeIds?: string[]) => {
      const res = await loadDigestOverviewAction({
        topicSlug: scope === DIGEST_ALL_TOPICS ? undefined : scope,
        excludeIds,
      }).catch(() => null);
      if (!res?.ok) {
        if (res?.unauthorized) handleUnauthorized(scope);
        else setError(res?.error ?? "Không thể tải danh sách ôn tập.");
        return null;
      }
      if (res.ownerKey !== ownerKey) {
        handleUnauthorized(scope);
        return null;
      }
      const next = res.overview;
      setError(null);
      setOverview(next);
      if (next.kind !== "ready") return null;
      setCardsById((prev) => ({ ...prev, ...buildCardsMap(next.reviewItems) }));
      return next;
    },
    [handleUnauthorized, ownerKey]
  );

  const refreshOverview = useCallback(
    (slug: string | null, excludeIds?: string[]) => {
      setOverview(null);
      startTransition(async () => {
        await fetchOverview(slug ?? DIGEST_ALL_TOPICS, excludeIds);
      });
    },
    [fetchOverview]
  );

  const attemptResume = useCallback(
    (saved: StoredDigestSession) => {
      startTransition(async () => {
        const res = await reconcileDigestSessionAction({
          ids: saved.queueIds,
          topicSlug:
            saved.topicScope === DIGEST_ALL_TOPICS
              ? undefined
              : saved.topicScope,
          startedAt: saved.startedAt,
        }).catch(() => null);
        if (!res || !res.ok) {
          if (res?.unauthorized) {
            handleUnauthorized(saved.topicScope);
            return;
          }
          setResumeError(res?.error ?? "Không thể kiểm tra lại phiên ôn.");
          return;
        }
        if (res.ownerKey !== ownerKey) {
          clearDigestSession();
          return;
        }
        setResumeError(null);
        setCardsById((prev) => ({ ...prev, ...buildCardsMap(res.items) }));
        const validIds = res.items.map((item) => item.id);
        const notice = formatReconcileNotice(res.skipped);
        const previousIds = saved.previousIds ?? [];
        if (
          shouldRefreshOnResume(
            notice,
            validIds.length,
            saved.queueIds.length,
            previousIds.length,
            initialOverviewRef.current
          )
        ) {
          refreshOverview(
            saved.topicScope,
            validIds.length && previousIds.length ? previousIds : undefined
          );
        }
        if (validIds.length === 0) {
          setCardsById({});
          clearDigestSession();
          dispatch({
            type: "resume",
            topicScope: saved.topicScope,
            sessionSize: saved.sessionSize,
            startedAt: saved.startedAt,
            queueIds: [],
            index: 0,
            revealed: false,
            viewedIds: [],
            deferredIds: [],
            phase: "active",
            notice,
          });
          return;
        }
        const cursor = resolveResumedCursor(saved, validIds);
        dispatch({
          type: "resume",
          topicScope: saved.topicScope,
          sessionSize: saved.sessionSize,
          startedAt: saved.startedAt,
          previousIds,
          queueIds: validIds,
          index: cursor.index,
          revealed: cursor.revealed,
          viewedIds: saved.viewedIds,
          deferredIds: saved.deferredIds,
          phase: saved.phase,
          notice,
        });
      });
    },
    [handleUnauthorized, ownerKey, refreshOverview]
  );

  useEffect(() => {
    const preferredSize = loadDigestSessionSize(ownerKey);
    dispatch({ type: "set_size", size: preferredSize });
    const dayKey = formatLocalDateKey(new Date());
    const saved = loadDigestSession(ownerKey, initialScope, dayKey);
    if (saved && saved.queueIds.length > 0) {
      attemptResume(saved);
    }
  }, [attemptResume, initialScope, ownerKey]);

  useEffect(() => {
    if (
      state.phase === "home" ||
      !state.startedAt ||
      state.queueIds.length === 0
    ) {
      return;
    }
    const versions: Record<string, string> = {};
    for (const id of state.queueIds) {
      const card = cardsById[id];
      if (card) versions[id] = card.version;
    }
    saveDigestSession({
      v: 1,
      ownerKey,
      topicScope: state.topicScope,
      dayKey: formatLocalDateKey(new Date()),
      startedAt: state.startedAt,
      sessionSize: state.sessionSize,
      previousIds: state.previousIds,
      queueIds: state.queueIds,
      versions,
      index: state.index,
      revealed: state.revealed,
      viewedIds: state.viewedIds,
      deferredIds: state.deferredIds,
      phase: state.phase,
    });
  }, [cardsById, ownerKey, state]);

  const reconcileActiveSession = useCallback(
    (refresh = false) => {
      if (state.phase === "home" || state.queueIds.length === 0) return;
      startTransition(async () => {
        const res = await reconcileDigestSessionAction({
          ids: state.queueIds,
          topicSlug:
            state.topicScope === DIGEST_ALL_TOPICS
              ? undefined
              : state.topicScope,
          startedAt: state.startedAt ?? undefined,
        }).catch(() => null);
        if (!res || !res.ok) {
          if (res?.unauthorized) {
            handleUnauthorized(state.topicScope);
          } else {
            setOverview(null);
            setError("Không thể kiểm tra lại danh sách ôn tập.");
          }
          return;
        }
        if (res.ownerKey !== ownerKey) {
          handleUnauthorized(state.topicScope);
          return;
        }
        setCardsById((prev) => ({ ...prev, ...buildCardsMap(res.items) }));
        const validIds = res.items.map((item) => item.id);
        if (refresh || validIds.length !== state.queueIds.length) {
          refreshOverview(
            state.topicScope,
            validIds.length && state.previousIds.length
              ? state.previousIds
              : undefined
          );
        }
        if (validIds.length === 0) {
          setCardsById({});
          clearDigestSession();
        }
        dispatch({
          type: "reconcile_queue",
          validIds,
          notice: formatReconcileNotice(res.skipped),
        });
      });
    },
    [
      handleUnauthorized,
      ownerKey,
      refreshOverview,
      state.phase,
      state.previousIds,
      state.queueIds,
      state.startedAt,
      state.topicScope,
    ]
  );

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      if (state.phase === "home") {
        const activeSlug =
          state.topicScope === DIGEST_ALL_TOPICS ? null : state.topicScope;
        refreshOverview(activeSlug);
      } else {
        reconcileActiveSession();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && state.phase !== "home") {
        reconcileActiveSession();
      }
    };
    const onRoadmapUpdated = () => {
      if (state.phase === "home") {
        const activeSlug =
          state.topicScope === DIGEST_ALL_TOPICS ? null : state.topicScope;
        setCardsById({});
        refreshOverview(activeSlug);
      } else {
        reconcileActiveSession(true);
      }
    };

    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("roadmap:updated", onRoadmapUpdated);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("roadmap:updated", onRoadmapUpdated);
    };
  }, [reconcileActiveSession, refreshOverview, state.phase, state.topicScope]);

  const handleSelectTopic = (slug: string | null) => {
    const normalized = slug?.trim().toLowerCase() || null;
    const nextScope = normalized ?? DIGEST_ALL_TOPICS;
    clearDigestSession();
    setCardsById({});
    setEnterDirection("none");
    dispatch({ type: "finish", topicScope: nextScope });
    router.replace(
      normalized
        ? `${DIGEST_PATH}?topic=${encodeURIComponent(normalized)}`
        : DIGEST_PATH
    );
    refreshOverview(normalized);
  };

  const handleSelectSize = (size: DigestSessionSize) => {
    saveDigestSessionSize(ownerKey, size);
    dispatch({ type: "set_size", size });
  };

  const handleStartSession = () => {
    if (!overview || overview.kind !== "ready") return;
    const eligible = overview.reviewItems
      .filter((item) => item.prompt !== null)
      .slice(0, state.sessionSize)
      .map((item) => item.id);
    if (eligible.length === 0 && overview.hasMoreCandidates) {
      startNextBatch();
      return;
    }
    setHasSeenSwipeHint(false);
    setEnterDirection("none");
    dispatch({
      type: "start",
      queueIds: eligible,
      topicScope: state.topicScope,
    });
  };

  const handleStartSingle = (item: DigestReviewItem) => {
    if (!item.prompt) return;
    setCardsById((prev) => ({ ...prev, [item.id]: item }));
    setHasSeenSwipeHint(false);
    setEnterDirection("none");
    dispatch({
      type: "start",
      queueIds: [item.id],
      topicScope: state.topicScope,
    });
  };

  const handleSwipe = useCallback(
    (direction: DigestSwipeDirection) => {
      const actionType = resolveSwipeAction(state.revealed, direction);
      if (actionType === "advance") {
        setHasSeenSwipeHint(true);
        setEnterDirection("right");
      } else if (actionType === "defer") {
        if (state.revealed) setHasSeenSwipeHint(true);
        setEnterDirection("left");
      } else {
        setEnterDirection("none");
      }
      dispatch({ type: actionType });
    },
    [state.revealed]
  );

  const handleFinish = () => {
    clearDigestSession();
    setCardsById({});
    setEnterDirection("none");
    dispatch({ type: "finish" });
    const activeSlug =
      state.topicScope === DIGEST_ALL_TOPICS ? null : state.topicScope;
    refreshOverview(activeSlug);
  };

  const activeCard =
    state.phase === "active"
      ? (cardsById[state.queueIds[state.index] ?? ""] ?? null)
      : null;

  const viewedItems = useMemo(
    () =>
      state.viewedIds
        .map((id) => cardsById[id])
        .filter((item): item is DigestReviewItem => Boolean(item)),
    [cardsById, state.viewedIds]
  );

  const deferredItems = useMemo(
    () =>
      state.deferredIds
        .map((id) => cardsById[id])
        .filter((item): item is DigestReviewItem => Boolean(item)),
    [cardsById, state.deferredIds]
  );

  const eligibleOutsideSession = useMemo(() => {
    if (!overview || overview.kind !== "ready") return [];
    const used = new Set([...state.previousIds, ...state.queueIds]);
    return overview.reviewItems.filter(
      (item) => item.prompt !== null && !used.has(item.id)
    );
  }, [overview, state.previousIds, state.queueIds]);

  const hasMore = overview?.kind === "ready" && overview.hasMoreCandidates;
  const nextBatchCount = Math.min(
    state.sessionSize,
    eligibleOutsideSession.length
  );

  const startNextBatch = () => {
    const start = (items: DigestReviewItem[]) => {
      const queueIds = items.slice(0, state.sessionSize).map((item) => item.id);
      if (!queueIds.length) return;
      setHasSeenSwipeHint(false);
      setEnterDirection("none");
      dispatch({ type: "start", queueIds, topicScope: state.topicScope });
    };
    if (nextBatchCount && !error) {
      start(eligibleOutsideSession);
      return;
    }
    startTransition(async () => {
      const used = new Set([
        ...state.previousIds,
        ...state.queueIds,
        ...collectPromptlessIds(cardsById, state.topicScope),
      ]);
      const next = await fetchOverview(state.topicScope, [...used]);
      if (next)
        start(
          next.reviewItems.filter((item) => item.prompt && !used.has(item.id))
        );
    });
  };

  const activeScopeSlug =
    state.topicScope === DIGEST_ALL_TOPICS ? null : state.topicScope;
  const topicsList = overview ? overview.topics : [];
  const activeSourceBase = activeCard
    ? lessonPath(activeCard.roadmapSlug, activeCard.slug)
    : "/";
  const activeSourceHref = activeCard?.prompt?.anchor
    ? `${activeSourceBase}#${activeCard.prompt.anchor}`
    : activeSourceBase;

  let phaseView: React.ReactNode;
  if (state.phase === "active" && activeCard) {
    phaseView = (
      <DigestSessionView
        card={activeCard}
        index={state.index}
        total={state.queueIds.length}
        revealed={state.revealed}
        canUndo={state.lastSnapshot !== null}
        hasSeenSwipeHint={hasSeenSwipeHint}
        isSheetOpen={isTopicSheetOpen || isSessionMenuOpen}
        resumeNotice={state.resumeNotice}
        enterDirection={enterDirection}
        onDismissNotice={() => dispatch({ type: "clear_notice" })}
        onReveal={() => dispatch({ type: "reveal" })}
        onAdvance={() => {
          setHasSeenSwipeHint(true);
          setEnterDirection("right");
          dispatch({ type: "advance" });
        }}
        onDefer={() => {
          if (state.revealed) setHasSeenSwipeHint(true);
          setEnterDirection("left");
          dispatch({ type: "defer" });
        }}
        onUndo={() => {
          setEnterDirection("left");
          dispatch({ type: "undo" });
        }}
        onFinish={handleFinish}
        onOpenMenu={() => setIsSessionMenuOpen(true)}
        onSwipe={handleSwipe}
      />
    );
  } else if (state.phase === "summary") {
    phaseView = (
      <DigestSummaryView
        total={state.queueIds.length}
        viewedItems={viewedItems}
        deferredItems={deferredItems}
        outsideRemaining={eligibleOutsideSession.length}
        hasMore={Boolean(hasMore)}
        isPending={isPending}
        error={error}
        nextBatchCount={nextBatchCount}
        canUndo={state.lastSnapshot !== null}
        onUndo={() => {
          setEnterDirection("left");
          dispatch({ type: "undo" });
        }}
        onReviewDeferred={() => {
          setHasSeenSwipeHint(false);
          setEnterDirection("none");
          dispatch({
            type: "start",
            queueIds: state.deferredIds,
            topicScope: state.topicScope,
          });
        }}
        onStartNextBatch={startNextBatch}
        onFinish={handleFinish}
      />
    );
  } else {
    phaseView = (
      <DigestTodayView
        overview={overview}
        error={error}
        resumeError={resumeError}
        resumeNotice={state.resumeNotice}
        isLoading={isPending}
        sessionSize={state.sessionSize}
        onRetry={() => refreshOverview(activeScopeSlug)}
        onRetryResume={() => {
          const saved = loadDigestSession(
            ownerKey,
            state.topicScope,
            formatLocalDateKey(new Date())
          );
          if (saved) attemptResume(saved);
        }}
        onDiscardSavedSession={() => {
          clearDigestSession();
          setResumeError(null);
        }}
        onDismissNotice={() => dispatch({ type: "clear_notice" })}
        onOpenTopicSheet={() => setIsTopicSheetOpen(true)}
        onSelectSize={handleSelectSize}
        onSelectTopic={handleSelectTopic}
        onStartSingle={handleStartSingle}
        onStartSession={handleStartSession}
      />
    );
  }

  return (
    <>
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {state.lastAnnouncement}
      </div>

      {phaseView}

      <DigestTopicSheet
        open={isTopicSheetOpen}
        onClose={() => setIsTopicSheetOpen(false)}
        topics={topicsList}
        activeTopicSlug={
          overview?.kind === "ready"
            ? (overview.activeTopic?.slug ?? null)
            : activeScopeSlug
        }
        onSelectTopic={handleSelectTopic}
      />

      {activeCard && (
        <DigestSessionMenuSheet
          open={isSessionMenuOpen}
          onClose={() => setIsSessionMenuOpen(false)}
          sourceHref={activeSourceHref}
          canUndo={state.lastSnapshot !== null}
          onUndo={() => {
            setEnterDirection("left");
            dispatch({ type: "undo" });
          }}
          onFinish={handleFinish}
        />
      )}
    </>
  );
}
