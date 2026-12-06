"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const START_DELAY_MS = 120;
const TRICKLE_INTERVAL_MS = 240;
const COMPLETE_FADE_DELAY_MS = 170;
const SAFETY_TIMEOUT_MS = 8000;

function isInternalNavigationClick(e: MouseEvent): boolean {
  if (e.defaultPrevented || e.button !== 0) return false;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (!(e.target instanceof Element)) return false;

  const anchor = e.target.closest<HTMLAnchorElement>("a[href]");
  if (!anchor) return false;
  if (anchor.hasAttribute("download")) return false;
  const target = anchor.getAttribute("target");
  if (target && target !== "_self") return false;

  const rawHref = anchor.getAttribute("href");
  if (!rawHref || rawHref.startsWith("#")) return false;

  try {
    const nextUrl = new URL(anchor.href, window.location.href);
    if (nextUrl.origin !== window.location.origin) return false;
    return (
      nextUrl.pathname !== window.location.pathname ||
      nextUrl.search !== window.location.search
    );
  } catch {
    return false;
  }
}

function nextTrickleProgress(current: number): number {
  if (current < 0.35) return current + 0.14;
  if (current < 0.65) return current + 0.08;
  if (current < 0.85) return current + 0.035;
  if (current < 0.94) return current + 0.012;
  return current;
}

function resolveNextPathname(url: string | URL | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(String(url), window.location.href);
    if (parsed.origin !== window.location.origin) return null;
    return parsed.pathname;
  } catch {
    return null;
  }
}

/**
 * Lightweight, direct-DOM top progress bar for App Router navigations
 * (Link taps, SwipeBackNavigator, router.push pathname changes, and browser back/forward).
 * Intentionally ignores history.replaceState so nuqs filter/tab updates never flash the bar.
 */
export function RouteTopLoader() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;

  const barRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef(false);
  const visibleRef = useRef(false);
  const progressRef = useRef(0);
  const startDelayTimerRef = useRef<number | null>(null);
  const startRafRef = useRef<number | null>(null);
  const trickleTimerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimers = () => {
      if (startDelayTimerRef.current !== null) {
        window.clearTimeout(startDelayTimerRef.current);
        startDelayTimerRef.current = null;
      }
      if (startRafRef.current !== null) {
        window.cancelAnimationFrame(startRafRef.current);
        startRafRef.current = null;
      }
      if (trickleTimerRef.current !== null) {
        window.clearInterval(trickleTimerRef.current);
        trickleTimerRef.current = null;
      }
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
        finishTimerRef.current = null;
      }
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }
    };

    const setBar = (scaleX: number, opacity: number, transition: string) => {
      const bar = barRef.current;
      if (!bar) return;
      bar.style.transition = transition;
      bar.style.opacity = String(opacity);
      bar.style.transform = `scaleX(${scaleX})`;
    };

    const finish = () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      clearTimers();
      if (!visibleRef.current) return;
      visibleRef.current = false;
      progressRef.current = 1;
      setBar(
        1,
        1,
        "transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease"
      );
      finishTimerRef.current = window.setTimeout(() => {
        setBar(1, 0, "opacity 220ms ease-out");
        finishTimerRef.current = window.setTimeout(() => {
          progressRef.current = 0;
          setBar(0, 0, "none");
        }, 230);
      }, COMPLETE_FADE_DELAY_MS);
    };

    const startTrickle = () => {
      trickleTimerRef.current = window.setInterval(() => {
        if (!activeRef.current) return;
        const next = Math.min(0.94, nextTrickleProgress(progressRef.current));
        if (next === progressRef.current) return;
        progressRef.current = next;
        setBar(
          next,
          1,
          "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)"
        );
      }, TRICKLE_INTERVAL_MS);
    };

    const revealBar = (initial: number) => {
      startDelayTimerRef.current = null;
      if (!activeRef.current) return;
      visibleRef.current = true;
      const bar = barRef.current;
      if (bar) {
        bar.style.transition = "none";
        bar.style.opacity = "1";
        bar.style.transform = "scaleX(0.04)";
      }
      startRafRef.current = window.requestAnimationFrame(() => {
        startRafRef.current = null;
        if (!activeRef.current) return;
        setBar(
          initial,
          1,
          "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 100ms ease"
        );
        startTrickle();
      });
    };

    const start = (initial = 0.24) => {
      // Mobile viewports sync header seamlessly with OS status bar and use centered loaders instead
      if (window.matchMedia?.("(max-width: 1023.98px)").matches) return;
      clearTimers();
      activeRef.current = true;
      visibleRef.current = false;
      progressRef.current = initial;
      startDelayTimerRef.current = window.setTimeout(
        () => revealBar(initial),
        START_DELAY_MS
      );
      safetyTimerRef.current = window.setTimeout(finish, SAFETY_TIMEOUT_MS);
    };

    const onClick = (e: MouseEvent) => {
      if (isInternalNavigationClick(e)) start();
    };

    const onPopState = () => start();

    // Catch programmatic router.push() pathname changes without interfering with replaceState (nuqs)
    const origPushState = window.history.pushState.bind(window.history);
    window.history.pushState = function patchedPushState(
      data: unknown,
      unused: string,
      url?: string | URL | null
    ) {
      const nextPathname = resolveNextPathname(url);
      if (nextPathname && nextPathname !== window.location.pathname && !activeRef.current) {
        start(0.35);
      }
      return origPushState(data, unused, url);
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);

    return () => {
      clearTimers();
      window.history.pushState = origPushState;
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  // Complete the bar whenever the App Router commits a new route
  useEffect(() => {
    if (!activeRef.current) return;
    activeRef.current = false;

    if (startDelayTimerRef.current !== null) {
      window.clearTimeout(startDelayTimerRef.current);
      startDelayTimerRef.current = null;
    }
    if (startRafRef.current !== null) {
      window.cancelAnimationFrame(startRafRef.current);
      startRafRef.current = null;
    }
    if (trickleTimerRef.current !== null) {
      window.clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }

    if (!visibleRef.current) return;
    visibleRef.current = false;

    const bar = barRef.current;
    if (!bar) return;

    bar.style.transition =
      "transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease";
    bar.style.opacity = "1";
    bar.style.transform = "scaleX(1)";

    const fadeTimer = window.setTimeout(() => {
      if (!barRef.current) return;
      barRef.current.style.transition = "opacity 220ms ease-out";
      barRef.current.style.opacity = "0";
      finishTimerRef.current = window.setTimeout(() => {
        if (!barRef.current) return;
        barRef.current.style.transition = "none";
        barRef.current.style.transform = "scaleX(0)";
        progressRef.current = 0;
      }, 230);
    }, COMPLETE_FADE_DELAY_MS);

    return () => window.clearTimeout(fadeTimer);
  }, [routeKey]);

  return (
    <div aria-hidden="true" className="roadmap-theme contents">
      <div
        ref={barRef}
        className="route-top-loader pointer-events-none fixed inset-x-0 top-0 z-50 hidden h-0.75 origin-left bg-primary opacity-0 motion-reduce:transition-none lg:block"
      >
        <span className="absolute right-0 top-0 h-full w-16 bg-gradient-to-r from-transparent to-primary-foreground/65" />
      </div>
    </div>
  );
}
