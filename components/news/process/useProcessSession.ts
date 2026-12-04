"use client";

import { useCallback, useEffect, useState } from "react";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";

const PROCESS_SESSION_KEY = "crisne:news-process-session:v1";

interface StoredProcessSession {
  matchByItemId: Record<string, MatchLessonsResponseDto>;
  processedIds: string[];
  staleMatches?: boolean;
}

function readStoredSession(): StoredProcessSession {
  if (typeof window === "undefined") {
    return { matchByItemId: {}, processedIds: [], staleMatches: false };
  }
  try {
    const raw = window.sessionStorage.getItem(PROCESS_SESSION_KEY);
    if (!raw) return { matchByItemId: {}, processedIds: [], staleMatches: false };
    const parsed = JSON.parse(raw) as Partial<StoredProcessSession>;
    return {
      matchByItemId:
        parsed.matchByItemId && typeof parsed.matchByItemId === "object"
          ? parsed.matchByItemId
          : {},
      processedIds: Array.isArray(parsed.processedIds)
        ? parsed.processedIds.filter((id): id is string => typeof id === "string")
        : [],
      staleMatches: Boolean(parsed.staleMatches),
    };
  } catch {
    return { matchByItemId: {}, processedIds: [], staleMatches: false };
  }
}

function writeStoredSession(data: StoredProcessSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(PROCESS_SESSION_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function clearProcessSessionStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PROCESS_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function useProcessSession(savedIdSet: ReadonlySet<string>) {
  const [sessionData, setSessionData] = useState<StoredProcessSession>(() => readStoredSession());

  useEffect(() => {
    writeStoredSession(sessionData);
  }, [sessionData]);

  const scopedMatches: Record<string, MatchLessonsResponseDto> = {};
  for (const [id, value] of Object.entries(sessionData.matchByItemId)) {
    if (savedIdSet.has(id)) {
      scopedMatches[id] = value;
    }
  }

  const setMatchByItemId = useCallback(
    (
      next:
        | Record<string, MatchLessonsResponseDto>
        | ((prev: Record<string, MatchLessonsResponseDto>) => Record<string, MatchLessonsResponseDto>)
    ) => {
      setSessionData((prev) => ({
        ...prev,
        staleMatches: false,
        matchByItemId: typeof next === "function" ? next(prev.matchByItemId) : next,
      }));
    },
    []
  );

  const recordProcessedIds = useCallback(
    (ids: string[], hasRemaining: boolean, catalogChanged = false) => {
      if (!hasRemaining) {
        clearProcessSessionStorage();
        setSessionData({ matchByItemId: {}, processedIds: [], staleMatches: false });
        return;
      }
      setSessionData((prev) => {
        const mergedProcessed = Array.from(new Set([...prev.processedIds, ...ids]));
        const nextMatches = { ...prev.matchByItemId };
        for (const id of ids) {
          delete nextMatches[id];
        }
        return {
          matchByItemId: nextMatches,
          processedIds: mergedProcessed,
          staleMatches: Boolean(prev.staleMatches || catalogChanged),
        };
      });
    },
    []
  );

  return {
    matchByItemId: scopedMatches,
    processedCount: sessionData.processedIds.length,
    hasStaleMatches: Boolean(sessionData.staleMatches) && Object.keys(scopedMatches).length > 0,
    setMatchByItemId,
    recordProcessedIds,
  };
}
