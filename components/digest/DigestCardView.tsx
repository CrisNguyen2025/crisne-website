"use client";

import { type ReactNode, useEffect, useRef } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { useDigestSwipe } from "@/hooks/use-digest-swipe";
import {
  DIGEST_TIER_LABELS,
  digestTier,
  formatDigestFacet,
  formatDigestNextReview,
  previewDigestSchedule,
} from "@/lib/roadmap/digest-facets";
import type {
  DigestGrade,
  DigestReviewItem,
  DigestReviewOutcome,
  PracticeAttempt,
} from "@/lib/roadmap/digest-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { cn } from "@/lib/utils";
import type { PracticeQuestion } from "@/packages/cgent-mcp/src/practice-contract";
import { DigestBlocks } from "./DigestBlocks";
import { DIGEST_MAIN_BUTTON, DIGEST_TEXT_BUTTON } from "./DigestFrame";

const GRADES: readonly (readonly [DigestGrade, string])[] = [
  ["hard", "Đoán"],
  ["good", "Nhớ"],
  ["easy", "Dễ"],
];

export function formatTierMove(
  before: number | null,
  after: number | null
): string {
  const from = digestTier(before);
  const to = digestTier(after);
  return from === to
    ? `Vẫn ở bậc ${DIGEST_TIER_LABELS[to]}`
    : `${DIGEST_TIER_LABELS[from]} → ${DIGEST_TIER_LABELS[to]}`;
}

export interface DigestCardActions {
  onChoose: (option: string | null) => void;
  onReveal: () => void;
  onGrade: (grade: DigestGrade) => void;
  onSubmit: (outcome: DigestReviewOutcome) => void;
  onDefer: () => void;
  onUndo: () => void;
}

interface DigestCardViewProps extends DigestCardActions {
  card: DigestReviewItem;
  practice: { question: PracticeQuestion; attempt: PracticeAttempt } | null;
  revealed: boolean;
  grade: DigestGrade;
  now: Date;
  isRetry: boolean;
  isSaving: boolean;
  // Lần ghi trước chưa xong: chỉ cho thử lại, không cho đổi mức
  pendingOutcome: DigestReviewOutcome | null;
  error: string | null;
  isSheetOpen: boolean;
  nextLabel: string;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, select, [contenteditable]") !== null;
const isControl = (target: EventTarget | null) =>
  target instanceof Element && target.closest("button, a, summary") !== null;

function answerOutcome(
  practice: DigestCardViewProps["practice"],
  grade: DigestGrade
): DigestReviewOutcome {
  if (!practice) return grade;
  return practice.attempt.selected === practice.question.correctOptionId
    ? grade
    : "lapse";
}

function resultLine(
  card: DigestReviewItem,
  outcome: DigestReviewOutcome,
  now: Date,
  isRetry: boolean
): string {
  if (isRetry) return "Ôn thêm, lịch giữ nguyên";
  const next = previewDigestSchedule(card.schedule, outcome, now);
  const when = formatDigestNextReview(next.nextReviewAt, now);
  if (outcome === "lapse") return `Gặp lại ${when}, vẫn hỏi mục này`;
  return `${formatTierMove(card.schedule.reviewIntervalDays, next.reviewIntervalDays)}, gặp lại ${when}`;
}

function QuestionOptions({
  question,
  attempt,
  onChoose,
}: {
  question: PracticeQuestion;
  attempt: PracticeAttempt;
  onChoose: (option: string) => void;
}) {
  return (
    <div className="mt-auto grid gap-2.5 pt-6 lg:mt-8 lg:pt-0">
      {attempt.order.map((id, n) => (
        <Button
          key={id}
          type="button"
          variant="outline"
          onClick={() => onChoose(id)}
          className="h-auto min-h-16 justify-between gap-4 rounded-2xl px-5 py-3 text-left text-base font-normal whitespace-normal cursor-pointer"
        >
          <span>{question.options.find((o) => o.id === id)?.text}</span>
          <span
            aria-hidden="true"
            className="hidden shrink-0 text-sm text-muted-foreground lg:inline"
          >
            {`Phím ${n + 1}`}
          </span>
        </Button>
      ))}
    </div>
  );
}

function Answer({
  card,
  practice,
  outcome,
  line,
}: {
  card: DigestReviewItem;
  practice: DigestCardViewProps["practice"];
  outcome: DigestReviewOutcome;
  line: string;
}) {
  const blocks = card.prompt?.blocks ?? [];
  if (!practice) {
    return (
      <>
        <AnswerHeading>So với đáp án</AnswerHeading>
        <p className="mt-1.5 text-base text-muted-foreground">
          {card.prompt?.question}
        </p>
        <div className="mt-5">
          <DigestBlocks blocks={blocks} />
        </div>
      </>
    );
  }
  const { question, attempt } = practice;
  const chosen = question.options.find((o) => o.id === attempt.selected);
  const correct = question.options.find(
    (o) => o.id === question.correctOptionId
  );
  const isRight = outcome !== "lapse";
  return (
    <>
      <AnswerHeading isLapse={!isRight}>
        {isRight ? "Đúng" : "Chưa nhớ"}
      </AnswerHeading>
      <p
        data-testid="digest-result-line"
        className="mt-1.5 text-base text-muted-foreground"
      >
        {line}
      </p>
      {chosen && !isRight && (
        <p className="mt-5 text-base leading-relaxed text-muted-foreground">
          {`Bạn chọn “${chosen.text.replace(/\.$/, "")}”. ${chosen.reason ?? ""}`}
        </p>
      )}
      <p className="mt-5 text-lg font-semibold">{correct?.text}</p>
      <p className="mt-2 text-base leading-relaxed">{question.explanation}</p>
      <div className="mt-4">
        <DigestBlocks
          blocks={blocks.filter((b) => b.kind === "code" || b.kind === "table")}
        />
      </div>
    </>
  );
}

function AnswerHeading({
  isLapse = false,
  children,
}: {
  isLapse?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h2
      ref={ref}
      tabIndex={-1}
      className={cn(
        "mt-6 text-2xl font-semibold tracking-tight outline-none lg:mt-18 lg:text-3xl",
        isLapse && "text-review-lapse"
      )}
    >
      {children}
    </h2>
  );
}

function TwoLineButton({
  label,
  detail,
  ...props
}: { label: string; detail: string } & React.ComponentProps<typeof Button>) {
  return (
    <Button type="button" {...props}>
      <span className="text-base font-semibold">{label}</span>
      <span className="text-xs tabular-nums">{detail}</span>
    </Button>
  );
}

const TWO_LINE = "h-16 flex-col gap-0.5 rounded-2xl cursor-pointer";

function AnswerFooter({
  card,
  practice,
  outcome,
  grade,
  now,
  isRetry,
  isSaving,
  pendingOutcome,
  error,
  nextLabel,
  onGrade,
  onSubmit,
}: DigestCardViewProps & { outcome: DigestReviewOutcome }) {
  const when = (value: DigestReviewOutcome) =>
    formatDigestNextReview(
      previewDigestSchedule(card.schedule, value, now).nextReviewAt,
      now
    );
  const isLocked = isSaving || pendingOutcome !== null;
  const isRecall = !practice;
  return (
    <div className="shrink-0 space-y-2.5 pt-3">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {practice && outcome !== "lapse" && !isRetry && (
        <div
          role="group"
          aria-label="Mức nhớ"
          className="grid grid-cols-3 gap-2"
        >
          {GRADES.map(([value, label]) => (
            <TwoLineButton
              key={value}
              label={label}
              detail={when(value)}
              variant="outline"
              aria-pressed={grade === value}
              disabled={isLocked}
              onClick={() => onGrade(value)}
              className={cn(
                TWO_LINE,
                grade === value &&
                  "border-primary bg-primary/10 ring-1 ring-primary"
              )}
            />
          ))}
        </div>
      )}
      {isRecall && pendingOutcome === null && (
        <div className="grid grid-cols-2 gap-2.5">
          <TwoLineButton
            label="Quên"
            detail={isRetry ? "giữ lịch" : when("lapse")}
            variant="outline"
            disabled={isLocked}
            onClick={() => onSubmit("lapse")}
            className={TWO_LINE}
          />
          <TwoLineButton
            label="Nhớ"
            detail={isRetry ? "giữ lịch" : when("good")}
            disabled={isLocked}
            onClick={() => onSubmit("good")}
            className={TWO_LINE}
          />
        </div>
      )}
      {(practice || pendingOutcome !== null) && (
        <Button
          type="button"
          disabled={isSaving}
          onClick={() => onSubmit(pendingOutcome ?? outcome)}
          data-testid="digest-next-btn"
          className={DIGEST_MAIN_BUTTON}
        >
          {pendingOutcome !== null && !isSaving ? "Thử lại" : nextLabel}
        </Button>
      )}
    </div>
  );
}

export function DigestCardView(props: DigestCardViewProps) {
  const {
    card,
    practice,
    revealed,
    grade,
    now,
    isRetry,
    isSaving,
    pendingOutcome,
    isSheetOpen,
  } = props;
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const questionRef = useRef<HTMLHeadingElement>(null);
  const outcome = answerOutcome(practice, grade);
  const prompt = card.prompt;
  const lessonHref = lessonPath(card.roadmapSlug, card.slug);
  const question = practice?.question.prompt ?? prompt?.question ?? card.title;

  // Đáp án đã mở thì tắt vuốt, để không ghi lịch do lỡ tay
  useDigestSwipe({
    stageRef,
    contentRef,
    enabled: !revealed && !isSheetOpen && !isSaving,
    onSwipe: (direction) => {
      if (direction === "left") props.onDefer();
      else if (!practice) props.onReveal();
    },
    shouldExit: (direction) => direction === "left",
  });

  useEffect(() => {
    if (!revealed) questionRef.current?.focus({ preventScroll: true });
    if (stageRef.current) stageRef.current.scrollTop = 0;
  }, [card.id, revealed]);

  useEffect(() => {
    if (isSheetOpen || isSaving) return;
    const runKey = (event: KeyboardEvent): boolean => {
      const key = event.key.toLowerCase();
      if (key === "enter") {
        if (isControl(event.target)) return false;
        if (revealed && (practice || pendingOutcome))
          props.onSubmit(pendingOutcome ?? outcome);
        else if (!revealed && !practice) props.onReveal();
        else return false;
        return true;
      }
      if (key === "z") {
        props.onUndo();
        return true;
      }
      if (revealed) return false;
      if (key === "s") {
        props.onDefer();
        return true;
      }
      const option = practice?.attempt.order[Number(key) - 1];
      if (!option) return false;
      props.onChoose(option);
      return true;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isTyping(event.target))
        return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (runKey(event)) event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  return (
    <>
      <div
        ref={stageRef}
        data-testid="digest-stage"
        className="group relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain [touch-action:pan-y_pinch-zoom]"
      >
        <div ref={contentRef} className="flex flex-1 flex-col">
          {revealed ? (
            <div className="pb-2">
              <Answer
                card={card}
                practice={practice}
                outcome={outcome}
                line={resultLine(card, pendingOutcome ?? outcome, now, isRetry)}
              />
              <Link
                href={
                  prompt?.anchor ? `${lessonHref}#${prompt.anchor}` : lessonHref
                }
                className={cn(
                  buttonVariants({ variant: "link" }),
                  DIGEST_TEXT_BUTTON,
                  "mt-1"
                )}
              >
                Xem đủ trong bài
              </Link>
            </div>
          ) : (
            <>
              <div className="mt-6 flex justify-between gap-3 text-sm text-muted-foreground lg:mt-18">
                <p>{`${card.title} · ${formatDigestFacet(prompt?.facet ?? null)}`}</p>
                <span
                  aria-hidden="true"
                  className="hidden shrink-0 group-data-[swipe-direction=left]:inline"
                >
                  ← Để sau
                </span>
              </div>
              <h2
                ref={questionRef}
                tabIndex={-1}
                className="mt-2 text-xl leading-snug font-semibold tracking-tight text-pretty outline-none lg:text-3xl"
              >
                {question}
              </h2>
              {practice ? (
                <QuestionOptions {...practice} onChoose={props.onChoose} />
              ) : (
                <>
                  <p className="mt-3 text-base text-muted-foreground">
                    Tự trả lời trong đầu, rồi mở để so.
                  </p>
                  <div className="mt-auto pt-6 lg:mt-8 lg:pt-0">
                    <Button
                      type="button"
                      onClick={props.onReveal}
                      data-testid="digest-reveal-btn"
                      className={DIGEST_MAIN_BUTTON}
                    >
                      Mở đáp án
                    </Button>
                  </div>
                </>
              )}
              <div className="mt-2 flex shrink-0 justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={props.onDefer}
                  className={cn(DIGEST_TEXT_BUTTON, "text-muted-foreground")}
                >
                  Để sau
                </Button>
                {practice && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => props.onChoose(null)}
                    className={cn(DIGEST_TEXT_BUTTON, "text-muted-foreground")}
                  >
                    Không nhớ
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {revealed && <AnswerFooter {...props} outcome={outcome} />}
    </>
  );
}
