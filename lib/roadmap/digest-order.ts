import type { DigestReviewBucket } from "./digest-types";

const MS_PER_DAY = 86_400_000;
const STALE_LEARNING_DAYS = 14;

export type DigestTimestampInput = Date | string | null | undefined;

export interface DigestKnownSortable {
  id: string;
  status?: string | null;
  nextReviewAt?: DigestTimestampInput;
  statusUpdatedAt?: DigestTimestampInput;
}

export interface DigestLearningSortable {
  id: string;
  status?: string | null;
  statusUpdatedAt?: DigestTimestampInput;
  updatedAt: Date | string;
}

export interface DigestClassifiedKnown<T> {
  due: T[];
  unscheduled: T[];
  upcoming: T[];
  reviewable: T[];
}

export interface DigestSelectedLearning<T> {
  item: T;
  activeSinceMs: number;
  isStale: boolean;
}

export function parseUtcMs(value: DigestTimestampInput): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function normalizeStatus(raw: string | null | undefined): string {
  const trimmed = raw?.trim().toLowerCase();
  return trimmed || "known";
}

function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

interface KeyedItem<T> {
  item: T;
  nextMs: number | null;
  statusMs: number | null;
}

function sortByTimestampThenId<T extends { id: string }>(
  entries: KeyedItem<T>[],
  getTimestamp: (entry: KeyedItem<T>) => number | null,
  nullsFirst = false
): T[] {
  return [...entries]
    .sort((a, b) => {
      const aTs = getTimestamp(a);
      const bTs = getTimestamp(b);
      if (aTs === null && bTs !== null) return nullsFirst ? -1 : 1;
      if (aTs !== null && bTs === null) return nullsFirst ? 1 : -1;
      if (aTs !== null && bTs !== null && aTs !== bTs) {
        return aTs - bTs;
      }
      return compareIds(a.item.id, b.item.id);
    })
    .map((entry) => entry.item);
}

export function classifyAndSortDigestKnown<T extends DigestKnownSortable>(
  items: readonly T[],
  now: Date | string
): DigestClassifiedKnown<T> {
  const nowMs = parseUtcMs(now) ?? Date.now();
  const dueEntries: KeyedItem<T>[] = [];
  const unscheduledEntries: KeyedItem<T>[] = [];
  const upcomingEntries: KeyedItem<T>[] = [];

  for (const item of items) {
    if (!item.id?.trim() || normalizeStatus(item.status) !== "known") continue;
    const nextMs = parseUtcMs(item.nextReviewAt);
    const statusMs = parseUtcMs(item.statusUpdatedAt);
    const entry: KeyedItem<T> = { item, nextMs, statusMs };

    if (nextMs === null) {
      unscheduledEntries.push(entry);
    } else if (nextMs <= nowMs) {
      dueEntries.push(entry);
    } else {
      upcomingEntries.push(entry);
    }
  }

  const due = sortByTimestampThenId(dueEntries, (entry) => entry.nextMs);
  const unscheduled = sortByTimestampThenId(unscheduledEntries, (entry) => entry.statusMs, true);
  const upcoming = sortByTimestampThenId(upcomingEntries, (entry) => entry.nextMs);

  return {
    due,
    unscheduled,
    upcoming,
    reviewable: [...due, ...unscheduled],
  };
}

export function selectDigestLearningItems<T extends DigestLearningSortable>(
  items: readonly T[],
  now: Date | string,
  limit = 2
): DigestSelectedLearning<T>[] {
  const nowMs = parseUtcMs(now) ?? Date.now();
  const staleCutoffMs = nowMs - STALE_LEARNING_DAYS * MS_PER_DAY;
  const candidates: DigestSelectedLearning<T>[] = [];

  for (const item of items) {
    if (!item.id?.trim() || normalizeStatus(item.status) !== "learning") continue;
    const activeSinceMs = parseUtcMs(item.statusUpdatedAt) ?? parseUtcMs(item.updatedAt);
    if (activeSinceMs === null) continue;
    candidates.push({
      item,
      activeSinceMs,
      isStale: activeSinceMs <= staleCutoffMs,
    });
  }

  candidates.sort((a, b) => {
    if (a.isStale !== b.isStale) return a.isStale ? -1 : 1;
    if (a.activeSinceMs !== b.activeSinceMs) return a.activeSinceMs - b.activeSinceMs;
    return compareIds(a.item.id, b.item.id);
  });

  return candidates.slice(0, Math.max(0, limit));
}

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function localCalendarDayDiff(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toUtc - fromUtc) / MS_PER_DAY);
}

export function formatDigestDueLabel(
  bucket: DigestReviewBucket,
  nextReviewAt: string | null,
  now: Date
): string {
  if (bucket === "unscheduled") return "Chưa có lịch";
  const dueMs = parseUtcMs(nextReviewAt);
  if (dueMs === null) return "Đến hạn";
  const overdueDays = localCalendarDayDiff(new Date(dueMs), now);
  return overdueDays >= 1 ? `Quá hạn ${overdueDays} ngày` : "Đến hạn";
}

export function formatDigestUpcomingLabel(nextReviewAt: string, now: Date): string {
  const ms = parseUtcMs(nextReviewAt);
  if (ms === null) return "";
  const date = new Date(ms);
  if (localCalendarDayDiff(now, date) === 0) {
    const time = new Intl.DateTimeFormat("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
    return `Hôm nay, ${time}`;
  }
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium" }).format(date);
}

export function formatDigestLearningLabel(activeSince: string, now: Date): string {
  const ms = parseUtcMs(activeSince);
  if (ms === null) return "Đang học";
  const days = Math.max(0, localCalendarDayDiff(new Date(ms), now));
  return days === 0 ? "Đang học hôm nay" : `Đang học ${days} ngày`;
}
