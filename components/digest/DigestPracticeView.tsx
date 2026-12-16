"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, Check, X, Undo2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { useDigestSwipe } from "@/hooks/use-digest-swipe";
import { lessonPath } from "@/lib/roadmap/paths";
import type {
  DigestReviewItem,
  PracticeAttempt,
} from "@/lib/roadmap/digest-types";
import type { PracticeQuestion } from "@/packages/cgent-mcp/src/practice-contract";

const labels = {
  true_false: "Đúng hay sai?",
  comparison: "Chọn một trong hai",
  scenario: "Tình huống",
};

function Feedback({
  question,
  attempt,
  href,
}: {
  question: PracticeQuestion;
  attempt: PracticeAttempt;
  href: string;
}) {
  const chosen = question.options.find((o) => o.id === attempt.selected);
  const correct = question.options.find(
    (o) => o.id === question.correctOptionId
  );
  const right = chosen?.id === question.correctOptionId;
  const another = question.options.filter(
    (o) => o.id !== chosen?.id && o.id !== correct?.id
  );
  return (
    <div className="space-y-4 text-base leading-relaxed">
      {chosen && !right && (
        <p className="flex items-start gap-2">
          <X className="mt-1 size-4 shrink-0" aria-hidden />
          Bạn chọn {chosen.text}
        </p>
      )}
      <p className="flex items-start gap-2 font-semibold">
        <Check aria-hidden className="mt-1 size-5 shrink-0" />
        {right ? "Đúng" : "Đáp án đúng"} · {correct?.text}
      </p>
      {chosen && !right && <p>{chosen.reason}</p>}
      <p>{question.explanation}</p>
      {attempt.first !== attempt.selected && (
        <p className="text-sm text-muted-foreground">
          Đang luyện lại · Giữ kết quả lần đầu.
        </p>
      )}
      {another.length > 0 && (
        <details>
          <summary className="cursor-pointer py-3 text-sm">
            Vì sao phương án khác chưa phù hợp?
          </summary>
          {another.map((o) => (
            <p key={o.id} className="mb-2 text-sm">
              <strong>{o.text}</strong> — {o.reason}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary className="cursor-pointer py-3 font-medium">
          Xem đoạn gốc
        </summary>
        <blockquote className="border-l-2 border-border pl-4 text-muted-foreground">
          {question.evidence.quote}
        </blockquote>
      </details>
      <Link
        href={href}
        className={buttonVariants({ variant: "outline", size: "lg" })}
      >
        Mở Lesson
      </Link>
    </div>
  );
}

interface Props {
  card: DigestReviewItem;
  question: PracticeQuestion;
  attempt: PracticeAttempt;
  index: number;
  total: number;
  revealed: boolean;
  canUndo: boolean;
  onChoose: (option: string | null) => void;
  onUndo: () => void;
  onRetry: () => void;
  onDefer: () => void;
  onAdvance: () => void;
  onFinish: () => void;
}

export function DigestPracticeView({
  card,
  question,
  attempt,
  index,
  total,
  revealed,
  canUndo,
  onChoose,
  onUndo,
  onRetry,
  onDefer,
  onAdvance,
  onFinish,
}: Props) {
  const stageRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const href = lessonPath(card.roadmapSlug, card.slug);
  const source = question.evidence.anchor
    ? href + "#" + question.evidence.anchor
    : href;
  const next = index + 1 === total ? "Hoàn tất lượt" : "Bài tiếp";
  const proceed = () => (revealed ? onAdvance() : onChoose(null));
  useDigestSwipe({
    stageRef,
    contentRef,
    enabled: true,
    onSwipe: (direction) => {
      if (direction === "right") proceed();
      else if (!revealed) onDefer();
    },
  });
  useEffect(() => {
    if (stageRef.current) stageRef.current.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [card.id, revealed]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          "button,summary,a,input,textarea,select,[contenteditable]"
        )
      )
        return;
      if (event.key === "ArrowRight") proceed();
      else if (event.key === "ArrowLeft" && !revealed) onDefer();
      else if (event.key.toLowerCase() === "z" && canUndo) onUndo();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });
  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="border-b border-border bg-card px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <span className="font-medium tabular-nums">
            Bài {index + 1}/{total}
          </span>
          <div className="flex items-center gap-2">
            {canUndo && !revealed && (
              <Button
                type="button"
                variant="ghost"
                onClick={onUndo}
                className="min-h-11"
              >
                <Undo2 aria-hidden />
                Hoàn tác
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={onFinish}
            >
              Kết thúc
            </Button>
          </div>
        </div>
      </header>
      <main
        id="main-content"
        ref={stageRef}
        className="group flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-5 [touch-action:pan-y_pinch-zoom]"
      >
        <div
          ref={contentRef}
          className="mx-auto my-auto w-full max-w-xl space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-8"
        >
          <div className="flex justify-between gap-2 text-sm text-muted-foreground">
            <h1 ref={title} tabIndex={-1} className="font-medium outline-none">
              {revealed ? "Lời giải" : labels[question.kind]}
            </h1>
            {!revealed && (
              <span
                aria-hidden
                className="hidden group-data-[swipe-direction=left]:inline"
              >
                ← Để sau
              </span>
            )}
            <span
              aria-hidden
              className="hidden group-data-[swipe-direction=right]:inline"
            >
              {revealed ? next : "Xem lời giải"} →
            </span>
          </div>
          <p className="text-lg font-semibold leading-relaxed break-words sm:text-xl">
            {question.prompt}
          </p>
          {revealed ? (
            <Feedback question={question} attempt={attempt} href={source} />
          ) : (
            <>
              {attempt.first !== undefined && (
                <p className="text-sm text-muted-foreground">
                  Luyện lại · Không thay đổi kết quả lần đầu.
                </p>
              )}
              <div
                className={
                  question.kind === "true_false"
                    ? "grid grid-cols-2 gap-3"
                    : "grid gap-3"
                }
              >
                {attempt.order.map((id) => (
                  <Button
                    key={id}
                    variant="outline"
                    type="button"
                    className="h-auto min-h-12 justify-start rounded-xl px-4 py-3 text-left text-base whitespace-normal"
                    onClick={() => onChoose(id)}
                  >
                    {question.options.find((o) => o.id === id)?.text}
                  </Button>
                ))}
              </div>
            </>
          )}
        </div>
      </main>
      <footer className="border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-xl gap-2">
          {revealed ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={onRetry}
            >
              Luyện lại
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={onDefer}
            >
              Để sau
            </Button>
          )}
          <Button
            key={revealed ? "next" : "solution"}
            type="button"
            className="min-h-11 flex-1"
            variant={revealed ? "default" : "secondary"}
            onClick={proceed}
          >
            {revealed ? next : "Xem lời giải"}
            <ArrowRight aria-hidden />
          </Button>
        </div>
      </footer>
    </div>
  );
}
