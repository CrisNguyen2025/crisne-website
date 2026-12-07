import React from "react";

export interface WidgetBannersProps {
  feedbackNotice: string | null;
  showMemoryBanner: boolean;
  memorySuggestionCount: number | null;
  onReviewMemory: () => void;
  onDismissMemory: () => void;
}

export function WidgetBanners({
  feedbackNotice,
  showMemoryBanner,
  memorySuggestionCount,
  onReviewMemory,
  onDismissMemory,
}: WidgetBannersProps) {
  return (
    <>
      {feedbackNotice && (
        <div
          role="status"
          className="mx-3 mb-1.5 rounded-md border border-[#B42318]/20 bg-[#FBEDE5] px-3 py-1.5 text-xs text-[#B42318]"
        >
          {feedbackNotice}
        </div>
      )}

      {showMemoryBanner && memorySuggestionCount !== null && (
        <div
          role="status"
          className="mx-3 mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-[#E6E4DF] bg-[#FAF9F7] px-2.5 py-1.5 text-[0.6875rem] text-[#1F1E1C]"
        >
          <span className="truncate">
            Cbot vừa rút ra gợi ý bộ nhớ mới ({memorySuggestionCount} đang chờ
            duyệt)
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onReviewMemory}
              className="cursor-pointer rounded bg-[#1F1E1C] px-2 py-0.5 font-medium text-white hover:opacity-90"
            >
              Xem & duyệt
            </button>
            <button
              type="button"
              aria-label="Đóng thông báo gợi ý bộ nhớ"
              onClick={onDismissMemory}
              className="cursor-pointer text-[#5E5B55] hover:text-[#1F1E1C]"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </>
  );
}
