import type { StoredDigestSession } from "@/lib/roadmap/digest-types";

const SESSION_KEY = "cgent:digest:session:v3";

// Dùng khi trình duyệt chặn sessionStorage
let memoryCopy: string | null = null;

function readRaw(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) ?? memoryCopy;
  } catch {
    return memoryCopy;
  }
}

export function clearDigestSession(): void {
  memoryCopy = null;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Không có sessionStorage thì bản trong RAM đã xoá là đủ
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

function isStoredSession(value: unknown): value is StoredDigestSession {
  if (!isObject(value) || value.v !== 3) return false;
  return (
    typeof value.ownerKey === "string" &&
    typeof value.topicScope === "string" &&
    typeof value.dayKey === "string" &&
    typeof value.startedAt === "string" &&
    Number.isInteger(value.index) &&
    (value.phase === "active" || value.phase === "summary") &&
    [value.previousIds, value.queueIds, value.deferredIds].every(isIdList) &&
    [value.facets, value.practice, value.records].every(isObject) &&
    (value.pending === null || isObject(value.pending)) &&
    (value.retry === null ||
      (isObject(value.retry) && isIdList(value.retry.ids)))
  );
}

export function saveDigestSession(session: StoredDigestSession): void {
  memoryCopy = JSON.stringify(session);
  try {
    window.sessionStorage.setItem(SESSION_KEY, memoryCopy);
  } catch {
    // Giữ bản trong RAM
  }
}

export function loadDigestSession(
  ownerKey: string,
  topicScope: string,
  dayKey: string
): StoredDigestSession | null {
  let saved: unknown = null;
  try {
    saved = JSON.parse(readRaw() ?? "null");
  } catch {
    // JSON hỏng thì coi như không có phiên
  }
  if (
    !isStoredSession(saved) ||
    saved.ownerKey !== ownerKey ||
    saved.dayKey !== dayKey
  ) {
    clearDigestSession();
    return null;
  }
  return saved.topicScope === topicScope ? saved : null;
}
