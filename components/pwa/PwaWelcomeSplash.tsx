"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  WELCOME_SEEN_KEY,
  WELCOME_THEME_COLOR,
  WELCOME_THEME_META_ATTR,
} from "@/components/pwa/pwa-welcome-init";
import { Button } from "@/components/ui/button";
import { CGentMark } from "@/components/ui/cgent-logo";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { SHARE_PATH } from "@/lib/news/paths";
import {
  NEWS_BRAND_ICON_SRC,
  NEWS_BRAND_ICON_SRCSET,
} from "@/lib/pwa/brand-assets";

const WELCOME_AUTO_EXIT_MS = 650;
const WELCOME_EXIT_DURATION_MS = 540;
const WELCOME_TARGET_GRACE_MS = 180;
const WELCOME_THEME_RELEASE_MS = 220;
const WELCOME_HANDOFF_LEAD_MS = 90;
const WELCOME_REDUCED_HOLD_MS = 350;
const WELCOME_REDUCED_EXIT_MS = 80;
const DEFAULT_EMBLEM_SIZE = 80;

type SplashStage = "playing" | "exiting";
type ExitMode = "flight" | "fade";

interface ExitInfo {
  mode: ExitMode;
  style: CSSProperties;
}

const FADE_EXIT: ExitInfo = { mode: "fade", style: {} };

interface ViewportDimensions {
  width: number;
  height: number;
}

function subscribeNoop(): () => void {
  return () => {};
}

function getServerFalse(): boolean {
  return false;
}

function hasWelcomeQueryParam(): boolean {
  try {
    return new URLSearchParams(window.location.search).get("welcome") === "1";
  } catch {
    return false;
  }
}

function isStandaloneDisplayMode(): boolean {
  try {
    const mediaStandalone =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches;
    const iosStandalone =
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true;
    return mediaStandalone || iosStandalone;
  } catch {
    return false;
  }
}

function hasSeenWelcomeInSession(): boolean {
  try {
    return window.sessionStorage.getItem(WELCOME_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markWelcomeSeenInSession(): void {
  try {
    window.sessionStorage.setItem(WELCOME_SEEN_KEY, "1");
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

/** Share target launches should save and get out of the way, so they never play the welcome splash. */
function isShareLaunch(): boolean {
  try {
    const { pathname } = window.location;
    return pathname === SHARE_PATH || pathname.startsWith(`${SHARE_PATH}/`);
  } catch {
    return false;
  }
}

function getShouldShowSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  if (isShareLaunch()) return false;
  const prePaintState = document.documentElement.dataset.pwaWelcome;
  if (prePaintState === "pending" || prePaintState === "playing") {
    return true;
  }
  if (hasWelcomeQueryParam()) {
    return true;
  }
  return isStandaloneDisplayMode() && !hasSeenWelcomeInSession();
}

function clearWelcomePrePaintState(): void {
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.pwaWelcome;
  }
}

/**
 * Ensures the dark `#07080C` welcome theme-color meta sits first in `<head>` while the splash plays.
 */
function ensureWelcomeThemeColor(): void {
  if (typeof document === "undefined" || !document.head) return;
  const existing = document.head.querySelector(`meta[${WELCOME_THEME_META_ATTR}]`);
  if (existing) {
    existing.setAttribute("content", WELCOME_THEME_COLOR);
    return;
  }
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  meta.content = WELCOME_THEME_COLOR;
  meta.setAttribute(WELCOME_THEME_META_ATTR, "");
  document.head.insertBefore(meta, document.head.firstChild);
}

/**
 * Hands the status bar back to the page theme-color. Only on dismiss: the hydration pass renders
 * with the server snapshot (hidden), and removing the meta there would recolor the bar mid-splash.
 */
function removeWelcomeThemeColor(): void {
  document
    .querySelectorAll(`meta[${WELCOME_THEME_META_ATTR}]`)
    .forEach((meta) => meta.remove());
}

function getStageDurationMs(
  stage: SplashStage,
  prefersReducedMotion: boolean,
): number {
  if (stage === "playing") {
    return prefersReducedMotion ? WELCOME_REDUCED_HOLD_MS : WELCOME_AUTO_EXIT_MS;
  }
  return prefersReducedMotion
    ? WELCOME_REDUCED_EXIT_MS
    : WELCOME_EXIT_DURATION_MS;
}

function getViewportDimensions(): ViewportDimensions {
  const width =
    window.innerWidth > 0
      ? window.innerWidth
      : document.documentElement.clientWidth || 1024;
  const height =
    window.innerHeight > 0
      ? window.innerHeight
      : document.documentElement.clientHeight || 768;
  return { width, height };
}

function isElementInViewport(rect: DOMRect, vp: ViewportDimensions): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < vp.height &&
    rect.left < vp.width
  );
}

function computeFlightStylesFromRects(
  targetRect: DOMRect,
  bouncerRect: DOMRect | null,
  vp: ViewportDimensions,
): CSSProperties {
  const bHeight =
    bouncerRect && bouncerRect.height > 0
      ? bouncerRect.height
      : DEFAULT_EMBLEM_SIZE;
  const fromCenterX =
    bouncerRect && bouncerRect.width > 0
      ? bouncerRect.left + bouncerRect.width / 2
      : vp.width / 2;
  const fromCenterY =
    bouncerRect && bouncerRect.height > 0
      ? bouncerRect.top + bouncerRect.height / 2
      : vp.height / 2;

  const toCenterX = targetRect.left + targetRect.width / 2;
  const toCenterY = targetRect.top + targetRect.height / 2;
  const dx = toCenterX - fromCenterX;
  const dy = toCenterY - fromCenterY;
  const s = targetRect.height / bHeight;

  return {
    "--welcome-fly-x": `${dx.toFixed(2)}px`,
    "--welcome-fly-y": `${dy.toFixed(2)}px`,
    "--welcome-fly-s": s.toFixed(4),
  } as CSSProperties;
}

/**
 * Batches all DOM/layout measurements in a single read pass before any state/style writes
 * (FLIP pattern — zero interleaved reads/writes, zero layout thrashing).
 */
function resolveExitTransition(splash: HTMLElement | null): ExitInfo {
  try {
    const target = document.querySelector("[data-splash-target]");
    if (!target) return FADE_EXIT;

    const bouncer = splash?.querySelector(".welcome-splash-bouncer") ?? null;

    // Single contiguous measurement block (reads only)
    const vp = getViewportDimensions();
    const targetRect = target.getBoundingClientRect();
    const bouncerRect = bouncer ? bouncer.getBoundingClientRect() : null;

    if (!isElementInViewport(targetRect, vp)) {
      return FADE_EXIT;
    }

    const style = computeFlightStylesFromRects(targetRect, bouncerRect, vp);
    return { mode: "flight", style };
  } catch {
    return FADE_EXIT;
  }
}

/**
 * Full-screen dark obsidian (#07080C) launch splash shown on installed standalone PWA cold start
 * (once per session) or when previewed via `?welcome=1`.
 * Renders an inline geometric CGent vector emblem on frame 1 (zero network/decode frame drop)
 * over a compositor-only ambient radial aura, flying smoothly into `[data-splash-target]` via `translate3d` + `scale`.
 */
export function PwaWelcomeSplash() {
  const prefersReducedMotion = useReducedMotion();
  const shouldShowOnLaunch = useSyncExternalStore(
    subscribeNoop,
    getShouldShowSnapshot,
    getServerFalse,
  );
  const [dismissed, setDismissed] = useState(false);
  const [stage, setStage] = useState<SplashStage>("playing");
  const [exitInfo, setExitInfo] = useState<ExitInfo | null>(null);
  const splashRef = useRef<HTMLElement | null>(null);
  const hasStartedExitRef = useRef(false);

  const isVisible = shouldShowOnLaunch && !dismissed;

  const handleRasterRef = useCallback((node: HTMLImageElement | null) => {
    if (node && node.complete && node.naturalWidth > 0) {
      node.dataset.ready = "true";
    }
  }, []);

  const startExit = useCallback(() => {
    if (hasStartedExitRef.current) return;
    hasStartedExitRef.current = true;

    // Measure before the stage flips so the emblem and header target are still at rest.
    const exit = prefersReducedMotion
      ? FADE_EXIT
      : resolveExitTransition(splashRef.current);
    setExitInfo(exit);
    setStage("exiting");
  }, [prefersReducedMotion]);

  const handleSkip = useCallback(() => {
    startExit();
  }, [startExit]);

  useEffect(() => {
    if (!isVisible) {
      if (dismissed) {
        clearWelcomePrePaintState();
        removeWelcomeThemeColor();
      }
      return;
    }

    document.documentElement.dataset.pwaWelcome = "playing";
    ensureWelcomeThemeColor();
    if (isStandaloneDisplayMode() && !hasWelcomeQueryParam()) {
      markWelcomeSeenInSession();
    }

    const delayMs = getStageDurationMs(stage, prefersReducedMotion);
    let graceObserver: MutationObserver | null = null;
    let graceTimer: number | null = null;
    let themeReleaseTimer: number | null = null;
    let handoffTimer: number | null = null;

    if (stage === "exiting" && !prefersReducedMotion) {
      themeReleaseTimer = window.setTimeout(() => {
        removeWelcomeThemeColor();
      }, WELCOME_THEME_RELEASE_MS);

      if (exitInfo?.mode === "flight") {
        handoffTimer = window.setTimeout(() => {
          if (document.documentElement.dataset.pwaWelcome) {
            document.documentElement.dataset.pwaWelcome = "handoff";
          }
        }, Math.max(0, WELCOME_EXIT_DURATION_MS - WELCOME_HANDOFF_LEAD_MS));
      }
    }

    const timer = window.setTimeout(() => {
      if (stage === "playing") {
        const needsSuspenseGrace =
          !prefersReducedMotion &&
          !document.querySelector("[data-splash-target]") &&
          Boolean(document.querySelector("[data-news-flow-loader]"));

        if (!needsSuspenseGrace) {
          startExit();
          return;
        }

        const finalizeGrace = () => {
          graceObserver?.disconnect();
          graceObserver = null;
          if (graceTimer !== null) {
            window.clearTimeout(graceTimer);
            graceTimer = null;
          }
          startExit();
        };

        graceObserver = new MutationObserver(() => {
          if (document.querySelector("[data-splash-target]")) {
            finalizeGrace();
          }
        });
        graceObserver.observe(document.body, { childList: true, subtree: true });
        graceTimer = window.setTimeout(finalizeGrace, WELCOME_TARGET_GRACE_MS);
        return;
      }
      clearWelcomePrePaintState();
      removeWelcomeThemeColor();
      setDismissed(true);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      graceObserver?.disconnect();
      if (graceTimer !== null) window.clearTimeout(graceTimer);
      if (themeReleaseTimer !== null) window.clearTimeout(themeReleaseTimer);
      if (handoffTimer !== null) window.clearTimeout(handoffTimer);
    };
  }, [isVisible, dismissed, stage, exitInfo?.mode, prefersReducedMotion, startExit]);

  useEffect(() => {
    if (!isVisible || stage === "exiting") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleSkip();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isVisible, stage, handleSkip]);

  useEffect(() => {
    return () => {
      clearWelcomePrePaintState();
      removeWelcomeThemeColor();
    };
  }, []);

  if (!isVisible) return null;

  return (
    <section
      ref={splashRef}
      aria-label="CGent welcome splash"
      className="welcome-splash"
      data-stage={stage}
      data-exit={exitInfo?.mode}
      style={exitInfo?.style}
      data-testid="pwa-welcome-splash"
    >
      <div className="welcome-splash-backdrop" aria-hidden="true">
        <div className="welcome-splash-aura" />
      </div>

      <Button
        type="button"
        variant="ghost"
        onClick={handleSkip}
        aria-label="Skip welcome screen"
        className="welcome-splash-skip fixed inset-0 h-full w-full rounded-none p-0 hover:bg-transparent active:translate-y-0"
      />

      <div className="welcome-splash-bouncer" aria-hidden="true">
        <CGentMark
          size={DEFAULT_EMBLEM_SIZE}
          className="welcome-splash-emblem"
        />
        {/* eslint-disable-next-line @next/next/no-img-element -- layered 3B Liquid Glass emblem for pixel-exact FLIP handoff to header */}
        <img
          ref={handleRasterRef}
          src={NEWS_BRAND_ICON_SRC}
          srcSet={NEWS_BRAND_ICON_SRCSET}
          alt=""
          width={DEFAULT_EMBLEM_SIZE}
          height={DEFAULT_EMBLEM_SIZE}
          decoding="sync"
          fetchPriority="high"
          onLoad={(e) => {
            e.currentTarget.dataset.ready = "true";
          }}
          className="welcome-splash-raster"
          data-ready="false"
        />
      </div>

      <footer className="welcome-splash-footer">
        <span className="welcome-splash-from">from</span>
        <span className="welcome-splash-brand">CGent</span>
      </footer>
    </section>
  );
}
