"use client";

import type {
  DigestSessionSize,
  StoredDigestSession,
} from "@/lib/roadmap/digest-types";

const SESSION_KEY = "cgent:digest:session:v1";
const PREF_KEY = "cgent:digest:pref:v1";

const memoryStorage = new Map<string, string>();

function readRawStorage(key: string): string | null {
  if (typeof window !== "undefined") {
    try {
      const val = window.sessionStorage.getItem(key);
      if (val !== null) return val;
    } catch {
      // Fall back to in-memory storage when sessionStorage is blocked
    }
  }
  return memoryStorage.get(key) ?? null;
}

function writeRawStorage(key: string, value: string): void {
  memoryStorage.set(key, value);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      // Keep RAM fallback silently when storage is blocked or full
    }
  }
}

function removeRawStorage(key: string): void {
  memoryStorage.delete(key);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore storage access failures
    }
  }
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === "string")
  );
}

function isVersionsRecord(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value).every((v) => typeof v === "string");
}

function isValidStoredSession(value: unknown): value is StoredDigestSession {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.v === 1 &&
    typeof obj.ownerKey === "string" &&
    typeof obj.topicScope === "string" &&
    typeof obj.dayKey === "string" &&
    typeof obj.startedAt === "string" &&
    (obj.sessionSize === 1 || obj.sessionSize === 3) &&
    (obj.previousIds === undefined || isStringArray(obj.previousIds)) &&
    isStringArray(obj.queueIds) &&
    isVersionsRecord(obj.versions) &&
    typeof obj.index === "number" &&
    Number.isInteger(obj.index) &&
    typeof obj.revealed === "boolean" &&
    isStringArray(obj.viewedIds) &&
    isStringArray(obj.deferredIds) &&
    (obj.phase === "active" || obj.phase === "summary")
  );
}

export function saveDigestSession(session: StoredDigestSession): void {
  const sanitized: StoredDigestSession = {
    v: 1,
    ownerKey: session.ownerKey,
    topicScope: session.topicScope,
    dayKey: session.dayKey,
    startedAt: session.startedAt,
    sessionSize: session.sessionSize,
    previousIds: session.previousIds ? [...session.previousIds] : undefined,
    queueIds: [...session.queueIds],
    versions: { ...session.versions },
    index: session.index,
    revealed: session.revealed,
    viewedIds: [...session.viewedIds],
    deferredIds: [...session.deferredIds],
    phase: session.phase,
  };
  writeRawStorage(SESSION_KEY, JSON.stringify(sanitized));
}

export function loadDigestSession(
  ownerKey: string,
  topicScope: string,
  dayKey: string
): StoredDigestSession | null {
  const raw = readRawStorage(SESSION_KEY);
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    removeRawStorage(SESSION_KEY);
    return null;
  }

  if (!isValidStoredSession(parsed)) {
    removeRawStorage(SESSION_KEY);
    return null;
  }

  if (parsed.ownerKey !== ownerKey || parsed.dayKey !== dayKey) {
    removeRawStorage(SESSION_KEY);
    return null;
  }

  if (parsed.topicScope !== topicScope) {
    return null;
  }

  return parsed;
}

export function clearDigestSession(): void {
  removeRawStorage(SESSION_KEY);
}

export function saveDigestSessionSize(
  ownerKey: string,
  size: DigestSessionSize
): void {
  writeRawStorage(PREF_KEY, JSON.stringify({ ownerKey, size }));
}

export function loadDigestSessionSize(ownerKey: string): DigestSessionSize {
  const raw = readRawStorage(PREF_KEY);
  if (!raw) return 3;
  try {
    const parsed = JSON.parse(raw) as { ownerKey?: unknown; size?: unknown };
    if (parsed.ownerKey !== ownerKey) {
      removeRawStorage(PREF_KEY);
      return 3;
    }
    return parsed.size === 1 || parsed.size === 3 ? parsed.size : 3;
  } catch {
    removeRawStorage(PREF_KEY);
    return 3;
  }
}
