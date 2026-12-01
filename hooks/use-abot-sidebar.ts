"use client";

import { useSyncExternalStore } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";

const DEFAULT_ABOT_WIDTH_REM = 25;
const COLLAPSE_LEFT_NAV_BASE_MAX_PX = 1365;

function getRootFontSize(): number {
  if (typeof document === "undefined") return 16;
  const parsed = parseFloat(
    getComputedStyle(document.documentElement).fontSize
  );
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 16;
}

function parseAbotWidthRem(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_ABOT_WIDTH_REM;
  if (trimmed.endsWith("rem")) {
    const val = parseFloat(trimmed);
    return Number.isFinite(val) && val > 0 ? val : DEFAULT_ABOT_WIDTH_REM;
  }
  if (trimmed.endsWith("px")) {
    const val = parseFloat(trimmed);
    return Number.isFinite(val) && val > 0
      ? val / getRootFontSize()
      : DEFAULT_ABOT_WIDTH_REM;
  }
  const num = parseFloat(trimmed);
  return Number.isFinite(num) && num > 0 ? num : DEFAULT_ABOT_WIDTH_REM;
}

function subscribeAbotSidebar(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("abot:sidebar-change", callback);
  const observer =
    typeof MutationObserver !== "undefined"
      ? new MutationObserver(callback)
      : null;
  observer?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-abot-sidebar"],
  });
  return () => {
    window.removeEventListener("abot:sidebar-change", callback);
    observer?.disconnect();
  };
}

function getAbotSidebarStateSnapshot(): string {
  if (typeof document === "undefined") return "0:25";
  const active = document.documentElement.dataset.abotSidebar === "true";
  const rawWidth = document.documentElement.style.getPropertyValue(
    "--abot-sidebar-width"
  );
  const widthRem = parseAbotWidthRem(rawWidth);
  return `${active ? "1" : "0"}:${widthRem}`;
}

export function useIsAbotSidebarOpen(): boolean {
  const snapshot = useSyncExternalStore(
    subscribeAbotSidebar,
    getAbotSidebarStateSnapshot,
    () => "0:25"
  );
  return snapshot.startsWith("1:");
}

export function useCollapseLeftNav(): boolean {
  const snapshot = useSyncExternalStore(
    subscribeAbotSidebar,
    getAbotSidebarStateSnapshot,
    () => "0:25"
  );
  const isAbotSidebarActive = snapshot.startsWith("1:");
  const abotWidthRem = Number(snapshot.slice(2)) || DEFAULT_ABOT_WIDTH_REM;
  const extraAbotPx = Math.max(0, (abotWidthRem - DEFAULT_ABOT_WIDTH_REM) * 16);
  const maxWidthPx = Math.round(COLLAPSE_LEFT_NAV_BASE_MAX_PX + extraAbotPx);
  const isTooNarrow = useMediaQuery(`(max-width: ${maxWidthPx}px)`);

  return isAbotSidebarActive && isTooNarrow;
}
