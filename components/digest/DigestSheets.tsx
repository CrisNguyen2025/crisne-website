"use client";

import Link from "next/link";
import { BookOpen, Check, ClipboardCheck, Play, Square, Undo2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import type {
  DigestReviewItem,
  DigestSessionSize,
  DigestTopicOption,
} from "@/lib/roadmap/digest-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { cn } from "@/lib/utils";

const SHEET_HEADER_CLASS =
  "flex items-center justify-between border-b border-border/80 px-4 py-3";
const SHEET_LIST_CLASS = "max-h-[65dvh] space-y-1 overflow-y-auto p-3";
const SHEET_ITEM_CLASS =
  "min-h-11 w-full justify-between rounded-xl px-3 text-left text-sm font-medium cursor-pointer";

export function DigestTopicSheet({
  open,
  onClose,
  topics,
  activeTopicSlug,
  onSelectTopic,
}: {
  open: boolean;
  onClose: () => void;
  topics: DigestTopicOption[];
  activeTopicSlug: string | null;
  onSelectTopic: (slug: string | null) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} side="bottom" label="Chọn Topic ôn nhẩm">
      <div className={SHEET_HEADER_CLASS}>
        <h2 className="text-base font-semibold text-foreground">Chọn Topic</h2>
        <Button
          type="button"
          variant="ghost"
          onClick={onClose}
          className="min-h-11 px-3 text-sm cursor-pointer"
        >
          Đóng
        </Button>
      </div>
      <div className={SHEET_LIST_CLASS}>
        <Button
          type="button"
          variant={activeTopicSlug === null ? "secondary" : "ghost"}
          aria-current={activeTopicSlug === null ? "true" : undefined}
          onClick={() => {
            onClose();
            onSelectTopic(null);
          }}
          className={SHEET_ITEM_CLASS}
        >
          <span>Tất cả Topic</span>
          {activeTopicSlug === null && (
            <Check className="size-4 text-[var(--editorial-accent)]" aria-hidden="true" />
          )}
        </Button>
        {topics.map((topic) => {
          const isSelected = activeTopicSlug === topic.slug;
          return (
            <Button
              key={topic.id}
              type="button"
              variant={isSelected ? "secondary" : "ghost"}
              aria-current={isSelected ? "true" : undefined}
              onClick={() => {
                onClose();
                onSelectTopic(topic.slug);
              }}
              className={SHEET_ITEM_CLASS}
            >
              <span className="truncate">{topic.title}</span>
              {isSelected && (
                <Check className="size-4 shrink-0 text-[var(--editorial-accent)]" aria-hidden="true" />
              )}
            </Button>
          );
        })}
      </div>
    </Sheet>
  );
}

export function DigestSizeSheet({
  open,
  onClose,
  sessionSize,
  onSelectSize,
}: {
  open: boolean;
  onClose: () => void;
  sessionSize: DigestSessionSize;
  onSelectSize: (size: DigestSessionSize) => void;
}) {
  const options: Array<{ size: DigestSessionSize; title: string; subtitle: string }> = [
    { size: 1, title: "1 bài", subtitle: "Ôn nhanh một lượt ngắn" },
    { size: 3, title: "3 bài", subtitle: "Mặc định cho một lượt trên tay" },
  ];

  return (
    <Sheet open={open} onClose={onClose} side="bottom" label="Đổi số bài mỗi lượt">
      <div className={SHEET_HEADER_CLASS}>
        <h2 className="text-base font-semibold text-foreground">Số bài mỗi lượt</h2>
        <Button
          type="button"
          variant="ghost"
          onClick={onClose}
          className="min-h-11 px-3 text-sm cursor-pointer"
        >
          Đóng
        </Button>
      </div>
      <div className="space-y-2 p-3">
        {options.map((option) => {
          const isSelected = sessionSize === option.size;
          return (
            <Button
              key={option.size}
              type="button"
              variant={isSelected ? "secondary" : "outline"}
              role="radio"
              aria-checked={isSelected}
              onClick={() => {
                onSelectSize(option.size);
                onClose();
              }}
              className="h-auto min-h-12 w-full justify-between rounded-xl px-4 py-3 text-left cursor-pointer"
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">
                  {option.title}
                </span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {option.subtitle}
                </span>
              </span>
              {isSelected && (
                <Check className="size-4 shrink-0 text-[var(--editorial-accent)]" aria-hidden="true" />
              )}
            </Button>
          );
        })}
      </div>
    </Sheet>
  );
}

export function DigestRowMenuSheet({
  item,
  onClose,
  onStartSingle,
}: {
  item: DigestReviewItem | null;
  onClose: () => void;
  onStartSingle: (item: DigestReviewItem) => void;
}) {
  const quizHref = item ? lessonPath(item.roadmapSlug, item.slug) : "/";
  const hasPrompt = Boolean(item?.prompt);

  return (
    <Sheet
      open={Boolean(item)}
      onClose={onClose}
      side="bottom"
      label={item ? `Tuỳ chọn cho bài ${item.title}` : "Tuỳ chọn bài học"}
    >
      {item && (
        <>
          <div className={SHEET_HEADER_CLASS}>
            <div className="min-w-0 pr-3">
              <h2 className="truncate text-base font-semibold text-foreground">
                {item.title}
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                {item.roadmapTitle}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              className="min-h-11 px-3 text-sm cursor-pointer"
            >
              Đóng
            </Button>
          </div>
          <div className="space-y-2 p-3">
            <Button
              type="button"
              variant="outline"
              disabled={!hasPrompt}
              onClick={() => {
                onClose();
                onStartSingle(item);
              }}
              className="h-auto min-h-12 w-full justify-start gap-3 rounded-xl px-4 py-3 text-left cursor-pointer"
            >
              <Play className="size-4 shrink-0 text-[var(--editorial-accent)]" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  Ôn riêng bài này
                </span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {hasPrompt
                    ? "Bắt đầu phiên nhẩm 1 bài · không đổi lịch ôn"
                    : "Bài chưa có đoạn trích văn bản để nhẩm"}
                </span>
              </span>
            </Button>
            <Link
              href={quizHref}
              onClick={onClose}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-auto min-h-12 w-full justify-start gap-3 rounded-xl px-4 py-3 text-left"
              )}
            >
              <ClipboardCheck className="size-4 shrink-0 text-foreground" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  Làm Quiz
                </span>
                <span className="block text-xs font-normal text-muted-foreground">
                  Mở Lesson Reader đúng bài để bắt đầu Quiz
                </span>
              </span>
            </Link>
          </div>
        </>
      )}
    </Sheet>
  );
}

export function DigestSessionMenuSheet({
  open,
  onClose,
  sourceHref,
  canUndo,
  onUndo,
  onFinish,
}: {
  open: boolean;
  onClose: () => void;
  sourceHref: string;
  canUndo: boolean;
  onUndo: () => void;
  onFinish: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} side="bottom" label="Tuỳ chọn phiên ôn nhẩm">
      <div className={SHEET_HEADER_CLASS}>
        <h2 className="text-base font-semibold text-foreground">Tuỳ chọn phiên</h2>
        <Button
          type="button"
          variant="ghost"
          onClick={onClose}
          className="min-h-11 px-3 text-sm cursor-pointer"
        >
          Đóng
        </Button>
      </div>
      <div className="space-y-2 p-3">
        <Link
          href={sourceHref}
          onClick={onClose}
          className={cn(
            buttonVariants({ variant: "outline" }),
            "min-h-12 w-full justify-start gap-3 rounded-xl px-4 text-sm font-medium"
          )}
        >
          <BookOpen className="size-4 shrink-0" aria-hidden="true" />
          <span>Mở bài trong Lesson Reader</span>
        </Link>
        {canUndo && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onClose();
              onUndo();
            }}
            className="min-h-12 w-full justify-start gap-3 rounded-xl px-4 text-sm font-medium cursor-pointer"
          >
            <Undo2 className="size-4 shrink-0" aria-hidden="true" />
            <span>Quay lại bước trước</span>
          </Button>
        )}
        <Button
          type="button"
          variant="destructive"
          onClick={() => {
            onClose();
            onFinish();
          }}
          className="min-h-12 w-full justify-start gap-3 rounded-xl px-4 text-sm font-medium cursor-pointer"
        >
          <Square className="size-4 shrink-0" aria-hidden="true" />
          <span>Dừng phiên</span>
        </Button>
      </div>
    </Sheet>
  );
}
