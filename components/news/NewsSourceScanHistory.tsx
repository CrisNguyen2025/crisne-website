"use client";

import React, { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsSourceScanDto, NewsSourceScanTrigger } from "@/lib/news/schemas";
import { dayjs } from "@/lib/roadmap/date-utils";
import { cn } from "@/lib/utils";

const TRIGGER_LABELS: Record<NewsSourceScanTrigger, string> = {
  cron: "Tự động",
  manual: "Quét ngay",
  manual_all: "Quét tất cả",
};

function formatScanResult(scan: NewsSourceScanDto): string {
  if (scan.error) return scan.error;
  if (scan.notModified) return "Feed không đổi";
  const parts = [`+${scan.queued} mới`, `${scan.duplicates} trùng`];
  if (scan.skippedErrors > 0) parts.push(`${scan.skippedErrors} bỏ qua`);
  return parts.join(" · ");
}

interface NewsSourceScanHistoryProps {
  /** null while loading */
  scans: NewsSourceScanDto[] | null;
  error: string | null;
  onClose: () => void;
}

const SCANS_INITIAL_COUNT = 3;
const SCANS_STEP = 5;

function ScanHistoryBody({
  scans,
  error,
}: {
  scans: NewsSourceScanDto[] | null;
  error: string | null;
}) {
  const [extraCount, setExtraCount] = useState(0);

  if (error) {
    return <p className="[overflow-wrap:anywhere] text-destructive">{error}</p>;
  }
  if (scans === null) {
    return (
      <p className="flex items-center gap-1.5 text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        <span>Đang tải…</span>
      </p>
    );
  }
  if (scans.length === 0) {
    return <p className="text-muted-foreground">Chưa có lần quét nào được ghi lại.</p>;
  }

  const visibleCount = Math.min(SCANS_INITIAL_COUNT + extraCount, scans.length);
  const visibleScans = scans.slice(0, visibleCount);
  const remaining = scans.length - visibleCount;

  return (
    <div className="space-y-2">
      <ul className="space-y-1.5">
        {visibleScans.map((scan) => (
          <li key={scan.id} className="flex min-w-0 items-baseline gap-2 leading-relaxed">
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {dayjs(scan.createdAt).format("HH:mm DD/MM")}
            </span>
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-foreground/80">
              {TRIGGER_LABELS[scan.trigger]}
            </span>
            <span
              className={cn(
                "min-w-0 [overflow-wrap:anywhere]",
                scan.error ? "text-destructive" : "text-foreground/90"
              )}
            >
              {formatScanResult(scan)}
            </span>
          </li>
        ))}
      </ul>

      {scans.length > SCANS_INITIAL_COUNT && (
        <div className="flex items-center gap-2">
          {remaining > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setExtraCount((prev) => prev + SCANS_STEP)}
              className="px-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Xem thêm ({Math.min(remaining, SCANS_STEP)}/{remaining})
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setExtraCount(0)}
              className="px-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Thu gọn
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Latest scans of one source, shown inside its collapsible card drawer. */
export function NewsSourceScanHistory({ scans, error, onClose }: NewsSourceScanHistoryProps) {
  return (
    <section
      aria-label="Lịch sử quét"
      className="mt-3 space-y-2.5 rounded-xl border border-border/70 bg-muted/25 p-3 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <h5 className="font-semibold text-foreground">Lịch sử quét</h5>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onClose}
          aria-label="Đóng lịch sử quét"
          className="text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <ScanHistoryBody error={error} scans={scans} />
    </section>
  );
}
