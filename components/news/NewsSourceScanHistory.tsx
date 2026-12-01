"use client";

import React, { useState } from "react";
import { ChevronRight, ExternalLink, Loader2, X } from "lucide-react";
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

function ScanSummaryContent({ scan }: { scan: NewsSourceScanDto }) {
  return (
    <>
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
    </>
  );
}

function ScanHistoryRow({
  scan,
  isExpanded,
  onToggle,
}: {
  scan: NewsSourceScanDto;
  isExpanded: boolean;
  onToggle: (scanId: string) => void;
}) {
  const items = scan.items ?? [];
  const hasItems = items.length > 0;

  if (!hasItems) {
    return (
      <li className="flex min-w-0 items-baseline gap-2 px-1.5 py-1 leading-relaxed">
        <span className="size-3.5 shrink-0" aria-hidden="true" />
        <ScanSummaryContent scan={scan} />
      </li>
    );
  }

  return (
    <li className="min-w-0">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        aria-expanded={isExpanded}
        onClick={() => onToggle(scan.id)}
        className="h-auto w-full justify-start gap-2 rounded-md px-1.5 py-1 text-left text-xs font-normal leading-relaxed hover:bg-muted/60 cursor-pointer"
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
            isExpanded && "rotate-90"
          )}
          aria-hidden="true"
        />
        <ScanSummaryContent scan={scan} />
      </Button>

      {isExpanded && (
        <ol className="mt-1 ml-5 space-y-1 border-l border-border/70 pl-2.5 pb-1">
          {items.map((item, index) => (
            <li
              key={item.id || item.url}
              className="flex min-w-0 items-baseline gap-1.5 leading-snug"
            >
              <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                #{index + 1}
              </span>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                title={item.title}
                className="inline-flex min-w-0 items-baseline gap-1 text-foreground/90 hover:text-foreground hover:underline [overflow-wrap:anywhere]"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{item.title}</span>
                <ExternalLink
                  className="size-3 shrink-0 translate-y-0.5 text-muted-foreground"
                  aria-hidden="true"
                />
              </a>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

function ScanHistoryBody({
  scans,
  error,
}: {
  scans: NewsSourceScanDto[] | null;
  error: string | null;
}) {
  const [extraCount, setExtraCount] = useState(0);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const toggleScan = (scanId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(scanId)) {
        next.delete(scanId);
      } else {
        next.add(scanId);
      }
      return next;
    });
  };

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
      <ul className="space-y-1">
        {visibleScans.map((scan) => (
          <ScanHistoryRow
            key={scan.id}
            scan={scan}
            isExpanded={expandedIds.has(scan.id)}
            onToggle={toggleScan}
          />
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
