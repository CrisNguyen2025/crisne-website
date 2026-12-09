"use client";

import { useCallback, useSyncExternalStore } from "react";

export const MOBILE_VIEWPORT_QUERY = "(max-width: 767px)";

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (callback: () => void) => {
      if (typeof globalThis.matchMedia !== "function") {
        return () => {};
      }
      const mediaQuery = globalThis.matchMedia(query);
      mediaQuery.addEventListener("change", callback);
      return () => mediaQuery.removeEventListener("change", callback);
    },
    [query]
  );

  const getSnapshot = useCallback(
    () =>
      typeof globalThis.matchMedia === "function"
        ? globalThis.matchMedia(query).matches
        : false,
    [query]
  );

  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
