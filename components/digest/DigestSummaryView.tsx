import { Button } from "@/components/ui/button";
import { digestTier } from "@/lib/roadmap/digest-facets";
import type { DigestReviewRecord } from "@/lib/roadmap/digest-types";
import { cn } from "@/lib/utils";
import { DIGEST_MAIN_BUTTON, DIGEST_TEXT_BUTTON } from "./DigestFrame";

export function summaryHeadline(
  records: DigestReviewRecord[],
  total: number,
  isRetried: boolean
): string {
  if (isRetried) return "Đã ôn lại bài quên";
  const ups = records.filter(
    ({ before, after }) =>
      digestTier(after.reviewIntervalDays) >
      digestTier(before.reviewIntervalDays)
  );
  const lapses = records.filter((record) => record.outcome === "lapse").length;
  const raised = ups.filter((record) => record.outcome !== "lapse").length;
  if (total > 1 && raised === total) return `Cả ${total} bài đã lên bậc`;
  const lines = [
    raised > 0 && `${raised} bài lên bậc`,
    lapses > 0 && `${lapses} bài gặp lại mai`,
  ].filter(Boolean);
  if (lines.length > 0) return lines.join("\n");
  return records.length > 0 ? "Giữ vững bậc cũ" : "Chưa ôn bài nào";
}

export function DigestSummaryView({
  headline,
  lapseCount,
  nextCount,
  canContinue,
  error,
  isLoading,
  onRetryLapsed,
  onContinue,
  onFinish,
}: {
  headline: string;
  // 0 khi không có bài quên hoặc đã ôn lại
  lapseCount: number;
  nextCount: number;
  canContinue: boolean;
  error: string | null;
  isLoading: boolean;
  onRetryLapsed: () => void;
  onContinue: () => void;
  onFinish: () => void;
}) {
  let mainLabel =
    nextCount > 0 ? `Ôn tiếp ${nextCount} bài` : "Tải lượt tiếp theo";
  if (error) mainLabel = "Thử lại";
  if (lapseCount > 0) mainLabel = `Ôn lại ${lapseCount} bài quên`;
  const hasNext = lapseCount > 0 || canContinue;
  return (
    <div className="mt-auto flex flex-col gap-1.5 pt-6 lg:mt-0 lg:pt-36">
      <p
        aria-hidden="true"
        className="mb-10 hidden text-3xl font-semibold tracking-tight whitespace-pre-line lg:block"
      >
        {headline}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {hasNext && (
        <Button
          type="button"
          disabled={isLoading}
          onClick={lapseCount > 0 ? onRetryLapsed : onContinue}
          data-testid="digest-continue-btn"
          className={DIGEST_MAIN_BUTTON}
        >
          {mainLabel}
        </Button>
      )}
      <Button
        type="button"
        variant={hasNext ? "link" : "default"}
        disabled={isLoading}
        onClick={onFinish}
        data-testid="digest-finish-btn"
        className={cn(hasNext ? DIGEST_TEXT_BUTTON : DIGEST_MAIN_BUTTON)}
      >
        Xong hôm nay
      </Button>
    </div>
  );
}
