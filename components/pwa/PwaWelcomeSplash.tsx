"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { Button } from "@/components/ui/button";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { SHARE_PATH } from "@/lib/news/paths";
import {
  WELCOME_SEEN_KEY,
  WELCOME_THEME_META_ATTR,
} from "@/components/pwa/pwa-welcome-init";

// The Welcome continues the OS splash: hold the same logo briefly, then fly it into the header.
const WELCOME_AUTO_EXIT_MS = 300;
const WELCOME_EXIT_DURATION_MS = 660;
const WELCOME_REDUCED_HOLD_MS = 300;
const WELCOME_REDUCED_EXIT_MS = 80;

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

function computeFlightStyles(
  target: Element,
  bouncer: Element | null,
  vp: ViewportDimensions,
): CSSProperties {
  const targetRect = target.getBoundingClientRect();
  const bouncerRect = bouncer?.getBoundingClientRect();

  const bHeight =
    bouncerRect && bouncerRect.height > 0 ? bouncerRect.height : 63;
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
  const color =
    window.getComputedStyle(target).color ||
    "var(--editorial-accent-rail, #157a36)";

  return {
    "--welcome-fly-x": `${dx.toFixed(2)}px`,
    "--welcome-fly-y": `${dy.toFixed(2)}px`,
    "--welcome-fly-s": s.toFixed(4),
    "--welcome-fly-color": color,
  } as CSSProperties;
}

function resolveExitTransition(splash: HTMLElement | null): ExitInfo {
  try {
    const target = document.querySelector("[data-splash-target]");
    if (!target) return FADE_EXIT;

    const vp = getViewportDimensions();
    const targetRect = target.getBoundingClientRect();
    if (!isElementInViewport(targetRect, vp)) {
      return FADE_EXIT;
    }

    const bouncer = splash?.querySelector(".welcome-splash-bouncer") ?? null;
    const style = computeFlightStyles(target, bouncer, vp);
    return { mode: "flight", style };
  } catch {
    return FADE_EXIT;
  }
}

/**
 * Minimal launch splash shown on installed standalone PWA cold start (once per session)
 * or when previewed via `?welcome=1`. It redraws the OS splash logo at the same size and
 * place, holds it briefly, then flies it into the header target logo.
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

  const startExit = useCallback(() => {
    if (hasStartedExitRef.current) return;
    hasStartedExitRef.current = true;

    // Measure before the stage flips so the logo and header target are still at rest.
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
      clearWelcomePrePaintState();
      return;
    }

    document.documentElement.dataset.pwaWelcome = "playing";
    if (isStandaloneDisplayMode() && !hasWelcomeQueryParam()) {
      markWelcomeSeenInSession();
    }

    const delayMs = getStageDurationMs(stage, prefersReducedMotion);

    const timer = window.setTimeout(() => {
      if (stage === "playing") {
        startExit();
        return;
      }
      clearWelcomePrePaintState();
      removeWelcomeThemeColor();
      setDismissed(true);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [isVisible, stage, prefersReducedMotion, startExit]);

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

  if (!isVisible) return null;

  return (
    <section
      ref={splashRef}
      aria-label="Crisne welcome splash"
      className="welcome-splash"
      data-stage={stage}
      data-exit={exitInfo?.mode}
      style={exitInfo?.style}
      data-testid="pwa-welcome-splash"
    >
      <div className="welcome-splash-backdrop" aria-hidden="true" />

      <Button
        type="button"
        variant="ghost"
        onClick={handleSkip}
        aria-label="Skip welcome screen"
        className="welcome-splash-skip fixed inset-0 h-full w-full rounded-none p-0 hover:bg-transparent active:translate-y-0"
      />

      <div className="welcome-splash-bouncer" aria-hidden="true">
        <svg
          className="welcome-logo-grad"
          width="76"
          height="63"
          viewBox="0 0 36 30"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id="crisne-welcome-cat-ear-grad"
              x1="3.5"
              y1="4.2"
              x2="32"
              y2="25.4"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#059669" />
              <stop offset="50%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#84CC16" />
            </linearGradient>
          </defs>
          <path
            d="M3.5 11.2L8.2 4.2L13.2 8.8C16 8.2 19.5 8.2 22.3 8.8L27.3 4.2L32 11.2"
            stroke="url(#crisne-welcome-cat-ear-grad)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M3.5 18H21.5"
            stroke="url(#crisne-welcome-cat-ear-grad)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M3.5 25.4H13"
            stroke="url(#crisne-welcome-cat-ear-grad)"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>

        <svg
          className="welcome-logo-solid"
          width="76"
          height="63"
          viewBox="0 0 36 30"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3.5 11.2L8.2 4.2L13.2 8.8C16 8.2 19.5 8.2 22.3 8.8L27.3 4.2L32 11.2"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M3.5 18H21.5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
          />
          <path
            d="M3.5 25.4H13"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </section>
  );
}
