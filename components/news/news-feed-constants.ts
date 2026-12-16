import { Archive, BookmarkCheck, EyeOff, Inbox } from "lucide-react";
import type {
  IngestStatus,
  NewsFeedResponseDto,
  NewsFeedSort,
  NewsFeedView,
  NewsOrigin,
  NewsWorkerHealthDto,
  SignalLevel,
} from "@/lib/news/schemas";

export const VIEW_VALUES = [
  "inbox",
  "saved",
  "staged",
  "savedArchived",
  "dismissed",
  "all",
  "done",
  "unread",
  "draft",
  "queue",
] as const;

export const SORT_VALUES = ["latest", "published_desc", "curated_first"] as const;

export const ORIGIN_OPTIONS: { value: "" | NewsOrigin; label: string }[] = [
  { value: "", label: "Tất cả nguồn" },
  { value: "share", label: "Share" },
  { value: "manual", label: "Manual" },
  { value: "cron", label: "RSS" },
  { value: "gmail", label: "Gmail Newsletter" },
];

export const INGEST_STATUS_FILTER_OPTIONS: { value: IngestStatus; label: string }[] = [
  { value: "ready", label: "Đã tóm tắt" },
  { value: "partial", label: "Chưa phân tích" },
  { value: "failed", label: "Lỗi" },
];

export const SIGNAL_LEVEL_FILTER_OPTIONS: { value: SignalLevel; label: string }[] = [
  { value: "high", label: "Tín hiệu cao" },
  { value: "medium", label: "Tín hiệu vừa" },
  { value: "low", label: "Tín hiệu thấp" },
];

export const SIGNAL_LEVEL_LABELS: Record<SignalLevel, string> = {
  high: "Tín hiệu cao",
  medium: "Tín hiệu vừa",
  low: "Tín hiệu thấp",
};

export const INGEST_STATUS_LABELS: Partial<Record<IngestStatus, string>> = {
  ready: "Đã tóm tắt",
  partial: "Chưa phân tích",
  failed: "Lỗi",
  queued: "Trong hàng đợi",
  processing: "Đang tóm tắt",
};

export const SORT_LABELS: Record<NewsFeedSort, string> = {
  latest: "Mới nhất",
  published_desc: "Ngày xuất bản",
  curated_first: "Ưu tiên tự chọn",
};

export const TAB_VIEWS: {
  id: NewsFeedView;
  label: string;
  countKey: keyof NewsFeedResponseDto["counts"];
  icon: typeof Inbox;
  iconClass: string;
  activeSegmentClass: string;
  leftBorderClass: string;
}[] = [
  {
    id: "inbox",
    label: "Chờ xử lý",
    countKey: "inbox",
    icon: Inbox,
    iconClass: "text-[var(--status-target)]",
    activeSegmentClass:
      "bg-[var(--status-target-bg)] font-semibold text-[var(--status-target)] ring-1 ring-[var(--status-target-border)] hover:bg-[var(--status-target-bg)] hover:text-[var(--status-target)]",
    leftBorderClass: "border-l-[var(--status-target)]",
  },
  {
    id: "saved",
    label: "Đã lưu",
    countKey: "saved",
    icon: BookmarkCheck,
    iconClass: "text-[var(--status-known)]",
    activeSegmentClass:
      "bg-[var(--status-known-bg)] font-semibold text-[var(--status-known)] ring-1 ring-[var(--status-known-border)] hover:bg-[var(--status-known-bg)] hover:text-[var(--status-known)]",
    leftBorderClass: "border-l-[var(--status-known)]",
  },
  {
    id: "savedArchived",
    label: "Lưu trữ",
    countKey: "savedArchived",
    icon: Archive,
    iconClass: "text-[var(--editorial-accent)]",
    activeSegmentClass:
      "bg-[var(--editorial-accent-soft)] font-semibold text-[var(--editorial-accent)] ring-1 ring-[var(--editorial-accent)]/30 hover:bg-[var(--editorial-accent-soft)] hover:text-[var(--editorial-accent)]",
    leftBorderClass: "border-l-[var(--editorial-accent)]",
  },
  {
    id: "dismissed",
    label: "Đã bỏ qua",
    countKey: "dismissed",
    icon: EyeOff,
    iconClass: "text-destructive",
    activeSegmentClass:
      "bg-destructive/10 font-semibold text-destructive ring-1 ring-destructive/25 hover:bg-destructive/10 hover:text-destructive",
    leftBorderClass: "border-l-destructive",
  },
];

export const EXTRA_VIEW_LABELS: Partial<Record<NewsFeedView, string>> = {
  all: "Tất cả",
  staged: "Chờ IDE",
  queue: "Hàng đợi",
  unread: "Chưa đọc",
  done: "Đã xử lý",
  draft: "Bài từ RSS",
};

export type WorkerStatusKey = "ok" | "offline" | "unconfigured" | "unknown";

export const WORKER_STATUS_META: Record<
  WorkerStatusKey,
  { key: WorkerStatusKey; label: string; shortLabel: string; dotClass: string; badgeClass: string }
> = {
  ok: {
    key: "ok",
    label: "Worker OK",
    shortLabel: "OK",
    dotClass: "bg-[var(--status-known)]",
    badgeClass: "bg-[var(--status-known-bg)] text-[var(--status-known)]",
  },
  offline: {
    key: "offline",
    label: "Worker offline",
    shortLabel: "Offline",
    dotClass: "bg-destructive",
    badgeClass: "bg-destructive/10 text-destructive",
  },
  unconfigured: {
    key: "unconfigured",
    label: "Chưa gắn worker",
    shortLabel: "Chưa gắn",
    dotClass: "bg-muted-foreground/60",
    badgeClass: "bg-muted text-muted-foreground",
  },
  unknown: {
    key: "unknown",
    label: "Worker",
    shortLabel: "Chưa rõ",
    dotClass: "bg-muted-foreground/60",
    badgeClass: "bg-muted text-muted-foreground",
  },
};

export function getWorkerStatusMeta(health: NewsWorkerHealthDto | null) {
  const status = health?.status;
  const base =
    status === "ok" || status === "offline" || status === "unconfigured"
      ? WORKER_STATUS_META[status]
      : WORKER_STATUS_META.unknown;
  const stats = health?.stats;
  if (!stats) return base;

  const parts: string[] = [base.label];
  if (typeof stats.inFlightJobs === "number" && typeof stats.maxConcurrency === "number") {
    parts.push(`${stats.inFlightJobs}/${stats.maxConcurrency} luồng`);
  }
  const queued = stats.pendingIngest + stats.pendingDiscovery;
  if (queued > 0) {
    parts.push(`${queued} chờ`);
  }
  if (stats.failedLast24h > 0) {
    parts.push(`${stats.failedLast24h} lỗi 24h`);
  }
  const cooling = (stats.geminiKeysCoolingDown ?? 0) + (stats.groqKeysCoolingDown ?? 0);
  if (cooling > 0) {
    parts.push(`${cooling} key cooldown`);
  }
  return {
    ...base,
    label: parts.join(" · "),
  };
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tagName = target.tagName;
  return tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT";
}
