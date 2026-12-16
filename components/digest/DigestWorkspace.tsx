"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  useDigestWorkspace,
  type DigestWorkspaceProps,
} from "@/hooks/use-digest-workspace";
import {
  digestTier,
  formatDigestFacet,
  formatDigestNextReview,
  previewDigestSchedule,
} from "@/lib/roadmap/digest-facets";
import { formatDigestDueLabel } from "@/lib/roadmap/digest-order";
import { activePractice } from "@/lib/roadmap/digest-practice";
import {
  currentLessonId,
  lapsedIds,
  type DigestSessionState,
} from "@/lib/roadmap/digest-reducer";
import type {
  DigestOverview,
  DigestReviewItem,
  DigestReviewOutcome,
} from "@/lib/roadmap/digest-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { DigestCardView, formatTierMove } from "./DigestCardView";
import { DIGEST_TEXT_BUTTON, DigestFrame, type DigestRow } from "./DigestFrame";
import { DigestSessionMenuSheet, DigestTopicSheet } from "./DigestSheets";
import type { DigestTone } from "./DigestStairs";
import { DigestSummaryView, summaryHeadline } from "./DigestSummaryView";
import {
  DigestMessage,
  DigestTodaySkeleton,
  DigestTodayView,
  todayHeadline,
} from "./DigestTodayView";

type DigestSession = ReturnType<typeof useDigestWorkspace>;
type DigestSheet = "topic" | "menu" | null;

/** Kết quả của bài đang xem đáp án, trước khi ghi. Ôn nhẩm chưa bấm thì chưa có. */
function previewOutcome(
  state: DigestSessionState,
  card: DigestReviewItem
): DigestReviewOutcome | null {
  if (state.pending) return state.pending.outcome;
  if (!state.revealed || state.retry) return null;
  const practice = activePractice(card, state.practice);
  if (!practice) return null;
  return practice.attempt.selected === practice.question.correctOptionId
    ? state.grade
    : "lapse";
}

function toneOf(
  state: DigestSessionState,
  outcome: DigestReviewOutcome | null,
  isCurrent: boolean
): DigestTone {
  if (outcome) return outcome === "lapse" ? "lapsed" : "remembered";
  return state.phase === "active" && !isCurrent ? "waiting" : "open";
}

function buildRow(
  state: DigestSessionState,
  item: DigestReviewItem,
  position: number,
  now: Date
): DigestRow {
  const isCurrent = currentLessonId(state) === item.id;
  const record = state.records[item.id];
  const preview = isCurrent && !record ? previewOutcome(state, item) : null;
  const after =
    record?.after ??
    (preview && previewDigestSchedule(item.schedule, preview, now));
  const outcome = record?.outcome ?? preview;
  const base = {
    id: item.id,
    number: position + 1,
    title: item.title,
    tier: digestTier((after ?? item.schedule).reviewIntervalDays),
    tone: toneOf(state, outcome, isCurrent),
    isCurrent,
  };
  if (after) {
    const before = record?.before ?? item.schedule;
    return {
      ...base,
      detail: formatTierMove(
        before.reviewIntervalDays,
        after.reviewIntervalDays
      ),
      when: formatDigestNextReview(after.nextReviewAt, now),
    };
  }
  if (state.deferredIds.includes(item.id))
    return { ...base, detail: "Để sau, giữ nguyên lịch", when: "" };
  return {
    ...base,
    detail: formatDigestFacet(item.prompt?.facet ?? null),
    when: formatDigestDueLabel(item.bucket, item.schedule.nextReviewAt, now),
  };
}

function countOtherTiers(
  overview: DigestOverview | null,
  rows: DigestRow[]
): number[] {
  const counts = [0, 0, 0, 0, 0];
  if (overview?.kind !== "ready") return counts;
  const inRound = new Set(rows.map((row) => row.id));
  for (const { id, reviewIntervalDays } of overview.knownIntervals) {
    if (!inRound.has(id)) counts[digestTier(reviewIntervalDays)] += 1;
  }
  return counts;
}

function sourceHref(card: DigestReviewItem): string {
  const path = lessonPath(card.roadmapSlug, card.slug);
  return card.prompt?.anchor ? `${path}#${card.prompt.anchor}` : path;
}

/** Nội dung cột phải của Hôm nay, theo thứ tự ưu tiên của lỗi. */
function HomeBody({
  overview,
  planned,
  now,
  error,
  resumeError,
  isLoading,
  onResume,
  onDiscard,
  onReload,
  onShowAll,
  onStart,
}: {
  overview: DigestOverview | null;
  planned: DigestReviewItem[];
  now: Date;
  error: string | null;
  resumeError: string | null;
  isLoading: boolean;
  onResume: () => void;
  onDiscard: () => void;
  onReload: () => void;
  onShowAll: () => void;
  onStart: () => void;
}) {
  const action = (
    label: string,
    onClick: () => void,
    variant: "default" | "outline" = "default"
  ) => (
    <Button
      type="button"
      variant={variant}
      disabled={isLoading}
      onClick={onClick}
      className="h-11 px-4 cursor-pointer"
    >
      {label}
    </Button>
  );
  if (resumeError)
    return (
      <DigestMessage text={resumeError} isAlert>
        {action("Thử tiếp tục lại", onResume)}
        {action("Bắt đầu mới", onDiscard, "outline")}
      </DigestMessage>
    );
  if (error)
    return (
      <DigestMessage text={error} isAlert>
        {action("Thử lại", onReload)}
      </DigestMessage>
    );
  if (!overview) return <DigestTodaySkeleton />;
  if (overview.kind === "invalid_topic")
    return (
      <DigestMessage
        text={`Topic “${overview.requestedTopicSlug}” không tồn tại`}
        detail="Chọn Topic khác, hoặc ôn toàn bộ kho."
      >
        {action("Xem tất cả Topic", onShowAll)}
      </DigestMessage>
    );
  return (
    <DigestTodayView
      overview={overview}
      planned={planned}
      now={now}
      isLoading={isLoading}
      onStart={onStart}
    />
  );
}

interface ScreenProps {
  session: DigestSession;
  rows: DigestRow[];
  onOpenSheet: (sheet: DigestSheet) => void;
}

function UndoButton({ session }: { session: DigestSession }) {
  if (!session.canUndo) return null;
  return (
    <Button
      type="button"
      variant="link"
      disabled={session.isSaving}
      onClick={session.undo}
      data-testid="digest-undo-btn"
      className={DIGEST_TEXT_BUTTON}
    >
      Hoàn tác
    </Button>
  );
}

function SessionScreen({
  session,
  rows,
  card,
  isSheetOpen,
  onOpenSheet,
}: ScreenProps & { card: DigestReviewItem; isSheetOpen: boolean }) {
  const { state } = session;
  const total = state.queueIds.length;
  const isRetry = state.retry !== null;
  const isLast = !isRetry && state.index + 1 === total;
  return (
    <DigestFrame
      isSession
      label={
        isRetry ? "Ôn lại bài quên" : `Bài ${state.index + 1} trên ${total}`
      }
      headline={`${total} bài cần ôn`}
      otherCounts={countOtherTiers(session.overview, rows)}
      rows={rows}
      notice={state.resumeNotice}
      onDismissNotice={session.clearNotice}
      actions={
        <>
          <UndoButton session={session} />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Tuỳ chọn phiên"
            onClick={() => onOpenSheet("menu")}
            className="size-11 rounded-xl cursor-pointer"
          >
            <MoreHorizontal className="size-5" aria-hidden="true" />
          </Button>
        </>
      }
    >
      <DigestCardView
        card={card}
        practice={activePractice(card, state.practice)}
        revealed={state.revealed}
        grade={state.grade}
        now={session.now}
        isRetry={isRetry}
        isSaving={session.isSaving}
        pendingOutcome={state.pending?.outcome ?? null}
        error={session.saveError}
        isSheetOpen={isSheetOpen}
        nextLabel={isLast ? "Xem kết quả" : "Bài tiếp"}
        onChoose={(option) => session.choose(card.id, option)}
        onReveal={session.reveal}
        onGrade={session.setGrade}
        onSubmit={session.submit}
        onDefer={session.defer}
        onUndo={session.undo}
      />
    </DigestFrame>
  );
}

function SummaryScreen({ session, rows }: Omit<ScreenProps, "onOpenSheet">) {
  const { state, planned, error } = session;
  const headline = summaryHeadline(
    Object.values(state.records),
    state.queueIds.length,
    state.retried
  );
  return (
    <DigestFrame
      label="Hết lượt"
      headline={headline}
      otherCounts={countOtherTiers(session.overview, rows)}
      rows={rows}
      notice={state.resumeNotice}
      onDismissNotice={session.clearNotice}
      actions={<UndoButton session={session} />}
    >
      <DigestSummaryView
        headline={headline}
        lapseCount={state.retried ? 0 : lapsedIds(state).length}
        nextCount={planned.length}
        canContinue={planned.length > 0 || session.hasMore || error !== null}
        error={session.saveError ?? error}
        isLoading={session.isLoading || session.isSaving}
        onRetryLapsed={session.startRetry}
        onContinue={session.start}
        onFinish={session.finish}
      />
    </DigestFrame>
  );
}

function HomeScreen({ session, rows, onOpenSheet }: ScreenProps) {
  const { overview, readyOverview, planned, error, resumeError } = session;
  const hasLessons = Boolean(readyOverview?.knownIntervals.length);
  const topicTitle = readyOverview?.activeTopic?.title ?? "Tất cả Topic";
  return (
    <DigestFrame
      label="Hôm nay"
      headline={
        readyOverview ? todayHeadline(readyOverview, planned.length) : undefined
      }
      otherCounts={hasLessons ? countOtherTiers(overview, rows) : null}
      rows={error || resumeError ? [] : rows}
      notice={session.state.resumeNotice}
      onDismissNotice={session.clearNotice}
      actions={
        overview && (
          <Button
            type="button"
            variant="ghost"
            disabled={session.isLoading}
            onClick={() => onOpenSheet("topic")}
            data-testid="digest-topic-picker"
            className="h-11 min-w-0 shrink gap-1 rounded-xl px-2 text-base font-normal text-muted-foreground cursor-pointer"
          >
            <span className="truncate">{topicTitle}</span>
            <ChevronDown className="size-4" aria-hidden="true" />
          </Button>
        )
      }
    >
      <HomeBody
        overview={overview}
        planned={planned}
        now={session.now}
        error={error}
        resumeError={resumeError}
        isLoading={session.isLoading}
        onResume={session.resume}
        onDiscard={session.discardSaved}
        onReload={session.reload}
        onShowAll={() => session.selectTopic(null)}
        onStart={session.start}
      />
    </DigestFrame>
  );
}

export function DigestWorkspace(props: DigestWorkspaceProps) {
  const session = useDigestWorkspace(props);
  const { state, activeCard, cardsById, overview, readyOverview } = session;
  const [openSheet, setOpenSheet] = useState<DigestSheet>(null);

  const roundItems =
    state.phase === "home"
      ? session.planned
      : state.queueIds.flatMap((id) => cardsById[id] ?? []);
  const rows = roundItems.map((item, i) =>
    buildRow(state, item, i, session.now)
  );
  const screen = { session, rows, onOpenSheet: setOpenSheet };

  let view: ReactNode;
  if (activeCard)
    view = (
      <SessionScreen
        {...screen}
        card={activeCard}
        isSheetOpen={openSheet !== null}
      />
    );
  else if (state.phase === "summary")
    view = <SummaryScreen session={session} rows={rows} />;
  else view = <HomeScreen {...screen} />;

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {state.lastAnnouncement}
      </div>
      {view}
      <DigestTopicSheet
        open={openSheet === "topic"}
        onClose={() => setOpenSheet(null)}
        topics={overview?.topics ?? []}
        activeTopicSlug={readyOverview?.activeTopic?.slug ?? null}
        onSelectTopic={session.selectTopic}
      />
      <DigestSessionMenuSheet
        open={openSheet === "menu" && activeCard !== null}
        onClose={() => setOpenSheet(null)}
        sourceHref={activeCard ? sourceHref(activeCard) : "/"}
        onFinish={session.finish}
      />
    </>
  );
}
