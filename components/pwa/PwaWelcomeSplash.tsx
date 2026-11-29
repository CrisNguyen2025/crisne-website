"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { useReducedMotion } from "@/hooks/use-reduced-motion";

const WELCOME_SEEN_KEY = "crisne:welcome-seen";
const WELCOME_AUTO_EXIT_MS = 1450;
const WELCOME_EXIT_DURATION_MS = 420;
const WELCOME_REDUCED_HOLD_MS = 450;
const WELCOME_REDUCED_EXIT_MS = 80;

type SplashStage = "playing" | "exiting";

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

function getShouldShowSnapshot(): boolean {
  if (typeof window === "undefined") return false;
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

/**
 * Full-screen editorial launch splash shown on installed standalone PWA cold start
 * (once per session) or when previewed via `?welcome=1`.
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

  const isVisible = shouldShowOnLaunch && !dismissed;
  const utcYear = new Date().getUTCFullYear();

  const handleSkip = useCallback(() => {
    setStage((current) => (current === "exiting" ? current : "exiting"));
  }, []);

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
        setStage("exiting");
        return;
      }
      clearWelcomePrePaintState();
      setDismissed(true);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [isVisible, stage, prefersReducedMotion]);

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
      aria-label="Crisne welcome splash"
      className="welcome-splash"
      data-stage={stage}
      data-testid="pwa-welcome-splash"
    >
      <Button
        type="button"
        variant="ghost"
        onClick={handleSkip}
        aria-label="Skip welcome screen"
        className="welcome-splash-skip fixed inset-0 h-full w-full rounded-none p-0 hover:bg-transparent active:translate-y-0"
      />

      <div className="welcome-splash-content">
        <div className="welcome-splash-stage">
          <span className="welcome-splash-shadow" aria-hidden="true" />
          <span className="welcome-splash-aura" aria-hidden="true" />
          <span
            className="welcome-splash-ring welcome-splash-ring-inner"
            aria-hidden="true"
          />
          <span
            className="welcome-splash-ring welcome-splash-ring-outer"
            aria-hidden="true"
          />

          <div className="welcome-splash-bouncer">
            <svg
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
                className="welcome-ce-ears"
                d="M3.5 11.2L8.2 4.2L13.2 8.8C16 8.2 19.5 8.2 22.3 8.8L27.3 4.2L32 11.2"
                stroke="url(#crisne-welcome-cat-ear-grad)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                className="welcome-ce-l1"
                d="M3.5 18H21.5"
                stroke="url(#crisne-welcome-cat-ear-grad)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                className="welcome-ce-l2"
                d="M3.5 25.4H13"
                stroke="url(#crisne-welcome-cat-ear-grad)"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </div>

        <div className="welcome-splash-slogan">
          <div className="welcome-splash-line-mask">
            <p className="welcome-splash-line1">Filter the noise.</p>
          </div>
          <div className="welcome-splash-line-mask">
            <p className="welcome-splash-line2">Keep what stays.</p>
          </div>
          <p className="welcome-splash-eyebrow">CRISNE</p>
        </div>
      </div>

      <footer className="welcome-splash-footer">@{utcYear}</footer>
    </section>
  );
}
