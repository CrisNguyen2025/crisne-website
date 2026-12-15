"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Loader2, Send, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ROADMAP_MODAL_TITLE_CLASS, RoadmapFormError } from "@/components/roadmap/RoadmapFormPrimitives";
import type { NewsItemDto } from "@/lib/news/schemas";
import { lessonPath } from "@/lib/roadmap/paths";
import * as newsService from "@/logic/news/newsService";

const QUICK_QUESTIONS = [
  "Tin này liên quan gì tới roadmap của tôi?",
  "Có điểm nào cập nhật hoặc mâu thuẫn với bài học cũ không?",
  "Nên tổng hợp tin này vào Topic hoặc Lesson nào?",
];

interface AskAbotNewsSheetProps {
  open: boolean;
  item: NewsItemDto;
  archiveItems?: NewsItemDto[];
  onClose: () => void;
}

export function AskAbotNewsSheet({ open, item, onClose, archiveItems }: AskAbotNewsSheetProps) {
  const [question, setQuestion] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof newsService.askAbotAboutNewsItem>
  > | null>(null);

  const askQuestion = async (promptText: string) => {
    const clean = promptText.trim();
    if (clean.length < 2 || isLoading) return;
    setQuestion(clean);
    setIsLoading(true);
    setError(null);
    try {
      setResult(null);
      const response = archiveItems
        ? await newsService.askAbotAboutNewsItem(
            item.id,
            clean,
            archiveItems.map((it) => it.id),
          )
        : await newsService.askAbotAboutNewsItem(item.id, clean);
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cbot chưa thể trả lời lúc này.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      side="right"
      label="Hỏi Cbot về bài tin"
      className="roadmap-theme sm:max-w-lg"
    >
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border bg-card px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)]">
            <Sparkles className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className={ROADMAP_MODAL_TITLE_CLASS}>
              {archiveItems ? `Hỏi Cbot về ${archiveItems.length} nguồn` : "Hỏi Cbot về tin này"}
            </h2>
            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{item.title}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Đóng hỏi Cbot"
          className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
        {archiveItems?.map((source, i) => (
          <Link
            key={source.id}
            className="block text-sm text-primary underline"
            href={`/news?view=savedArchived&item=${encodeURIComponent(source.id)}`}
          >
            [{i + 1}] {source.title}
          </Link>
        ))}
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Gợi ý nhanh</p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_QUESTIONS.map((preset) => (
              <Button
                key={preset}
                type="button"
                variant="outline"
                size="xs"
                disabled={isLoading}
                onClick={() => void askQuestion(preset)}
                className="h-auto whitespace-normal rounded-xl px-2.5 py-1.5 text-left text-xs cursor-pointer"
              >
                {preset}
              </Button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askQuestion(question);
          }}
          className="space-y-2"
        >
          <label htmlFor="ask-abot-question" className="text-xs font-medium text-muted-foreground">
            Câu hỏi cho Cbot
          </label>
          <div className="flex gap-2">
            <input
              id="ask-abot-question"
              type="text"
              maxLength={600}
              disabled={isLoading}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Hỏi Cbot cách kết nối với K-Hub..."
              className="h-9 min-w-0 flex-1 rounded-xl border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Button
              type="submit"
              size="sm"
              disabled={isLoading || question.trim().length < 2}
              className="h-9 shrink-0 gap-1.5 px-3 text-xs cursor-pointer"
            >
              {isLoading ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-3.5" aria-hidden="true" />
              )}
              <span>Hỏi</span>
            </Button>
          </div>
        </form>

        {error && <RoadmapFormError message={error} />}

        {result && (
          <div className="space-y-4 rounded-2xl border border-border bg-card p-4">
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {result.answer}
            </div>

            {result.relatedLessons.length > 0 && (
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Bài học K-Hub liên quan
                </p>
                <ul className="space-y-1.5">
                  {result.relatedLessons.map((rel) => (
                    <li key={rel.lessonId}>
                      <Link
                        href={lessonPath(rel.topicSlug, rel.lessonSlug)}
                        className="inline-flex items-center gap-1 text-sm font-medium text-[var(--editorial-accent)] hover:underline"
                      >
                        <span>
                          {rel.topicTitle} · {rel.title}
                        </span>
                        <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
