import type { ReactNode } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatDigestUpcomingLabel } from "@/lib/roadmap/digest-order";
import type {
  DigestReadyOverview,
  DigestReviewItem,
} from "@/lib/roadmap/digest-types";
import { lessonPath } from "@/lib/roadmap/paths";
import { cn } from "@/lib/utils";
import { DIGEST_MAIN_BUTTON } from "./DigestFrame";

export function todayHeadline(
  overview: DigestReadyOverview,
  plannedCount: number
): string {
  if (plannedCount > 0) return `${plannedCount} bài cần ôn`;
  if (overview.totalLessonsInScope === 0) return "Chưa có bài nào ở đây";
  if (overview.reviewableTotal === 0) return "Không có bài đến hạn";
  return `${overview.reviewableTotal} bài chưa có đoạn để hỏi`;
}

function MainLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        buttonVariants({ variant: "default" }),
        DIGEST_MAIN_BUTTON,
        "mt-auto lg:mt-10"
      )}
    >
      {children}
    </Link>
  );
}

function NextLesson({ label, title }: { label: ReactNode; title: string }) {
  return (
    <div className="mt-6 space-y-1.5 border-t border-border pt-5">
      <p suppressHydrationWarning className="text-sm text-muted-foreground">
        {label}
      </p>
      <p className="text-lg font-semibold">{title}</p>
    </div>
  );
}

function NothingDue({
  overview,
  now,
}: {
  overview: DigestReadyOverview;
  now: Date;
}) {
  const { nextUpcoming, suggestedTarget } = overview;
  const learning = overview.learningItems[0];
  const reading = learning ?? suggestedTarget;
  return (
    <div className="flex flex-1 flex-col pb-2 lg:pt-28">
      {nextUpcoming && (
        <NextLesson
          label={`Bài gần nhất: ${formatDigestUpcomingLabel(nextUpcoming.nextReviewAt, now)}`}
          title={nextUpcoming.title}
        />
      )}
      {reading && (
        <NextLesson
          label={learning ? "Đang học dở" : "Mục tiêu tiếp theo"}
          title={reading.title}
        />
      )}
      <div className="mt-auto pt-8 lg:mt-0">
        <MainLink
          href={reading ? lessonPath(reading.roadmapSlug, reading.slug) : "/"}
        >
          {!reading && "Về trang chủ"}
          {reading && (learning ? "Đọc tiếp bài đang học" : "Bắt đầu học")}
        </MainLink>
      </div>
    </div>
  );
}

export function DigestTodayView({
  overview,
  planned,
  now,
  isLoading,
  onStart,
}: {
  overview: DigestReadyOverview;
  planned: DigestReviewItem[];
  now: Date;
  isLoading: boolean;
  onStart: () => void;
}) {
  if (overview.reviewableTotal === 0)
    return <NothingDue overview={overview} now={now} />;

  const firstItem = planned[0];
  const canFindMore = Boolean(overview.hasMoreCandidates);
  if (!firstItem && !canFindMore) {
    const unreadable = overview.reviewItems[0];
    return (
      <div className="flex flex-1 flex-col pt-6 lg:pt-28">
        <p className="text-base text-muted-foreground">
          Bài chưa có đoạn chữ nào đủ dài để hỏi. Đọc lại trong Lesson Reader.
        </p>
        <MainLink
          href={
            unreadable
              ? lessonPath(unreadable.roadmapSlug, unreadable.slug)
              : "/"
          }
        >
          {unreadable ? "Mở bài" : "Về trang chủ"}
        </MainLink>
      </div>
    );
  }

  const others = overview.reviewableTotal - planned.length;
  return (
    <div className="flex flex-1 flex-col">
      {firstItem && (
        <div className="hidden pt-36 lg:block">
          <h2 className="text-3xl leading-snug font-semibold tracking-tight text-pretty">
            {firstItem.practice?.question.prompt ?? firstItem.prompt?.question}
          </h2>
          <p className="mt-3.5 text-lg text-muted-foreground">
            Câu đầu tiên. Nghĩ sẵn câu trả lời rồi bắt đầu.
          </p>
        </div>
      )}
      <div className="mt-auto pt-4 lg:mt-10 lg:pt-0">
        {firstItem && others > 0 && (
          <p className="mb-3 text-center text-sm tabular-nums text-muted-foreground lg:text-left">
            {`Còn ${others} bài`}
          </p>
        )}
        <Button
          type="button"
          disabled={isLoading}
          onClick={onStart}
          data-testid="digest-start-btn"
          className={DIGEST_MAIN_BUTTON}
        >
          {firstItem ? `Ôn ${planned.length} bài` : "Tìm bài có đoạn để hỏi"}
        </Button>
      </div>
    </div>
  );
}

export function DigestTodaySkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải danh sách ôn tập"
      className="space-y-4 pt-4"
    >
      <div className="skeleton-shimmer h-9 w-48 rounded-xl" />
      <div className="skeleton-shimmer h-48 w-full rounded-xl" />
      <div className="skeleton-shimmer h-14 w-full rounded-xl" />
      <div className="skeleton-shimmer h-14 w-full rounded-xl" />
    </div>
  );
}

export function DigestMessage({
  text,
  detail,
  isAlert = false,
  children,
}: {
  text: string;
  detail?: string;
  isAlert?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      role={isAlert ? "alert" : undefined}
      className="mt-6 rounded-2xl border border-border bg-card p-5"
    >
      <p className="text-base font-medium">{text}</p>
      {detail && <p className="mt-1 text-sm text-muted-foreground">{detail}</p>}
      <div className="mt-4 flex flex-wrap gap-2">{children}</div>
    </section>
  );
}
