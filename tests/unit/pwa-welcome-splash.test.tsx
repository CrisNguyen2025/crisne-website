// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PwaWelcomeSplash } from "@/components/pwa/PwaWelcomeSplash";
import {
  PWA_WELCOME_INIT_SCRIPT,
  WELCOME_SEEN_KEY,
  WELCOME_THEME_COLOR,
  WELCOME_THEME_META_ATTR,
} from "@/components/pwa/pwa-welcome-init";

const HOLD_MS = 300;
const EXIT_MS = 660;

function runInitScript() {
  new Function(PWA_WELCOME_INIT_SCRIPT)();
}

function welcomeThemeMetas() {
  return document.head.querySelectorAll(`meta[${WELCOME_THEME_META_ATTR}]`);
}

function mockMedia({
  standalone = false,
  reducedMotion = false,
}: {
  standalone?: boolean;
  reducedMotion?: boolean;
} = {}) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches:
        query === "(display-mode: standalone)"
          ? standalone
          : query === "(prefers-reduced-motion: reduce)"
            ? reducedMotion
            : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function setIosStandalone(value: boolean | undefined) {
  Object.defineProperty(window.navigator, "standalone", {
    configurable: true,
    get: () => value,
  });
}

describe("PwaWelcomeSplash", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    delete document.documentElement.dataset.pwaWelcome;
    window.history.replaceState({}, "", "/");
    setIosStandalone(undefined);
    mockMedia({ standalone: false, reducedMotion: false });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete document.documentElement.dataset.pwaWelcome;
    welcomeThemeMetas().forEach((meta) => meta.remove());
    window.history.replaceState({}, "", "/");
    setIosStandalone(undefined);
    vi.restoreAllMocks();
  });

  describe("pre-paint init script", () => {
    it("sets pending and puts the splash theme-color first in <head> on a standalone cold start", () => {
      const pageMeta = document.createElement("meta");
      pageMeta.name = "theme-color";
      pageMeta.content = "#ffffff";
      document.head.appendChild(pageMeta);
      mockMedia({ standalone: true });

      runInitScript();

      expect(document.documentElement.dataset.pwaWelcome).toBe("pending");
      const first = document.head.querySelector('meta[name="theme-color"]');
      expect(first?.hasAttribute(WELCOME_THEME_META_ATTR)).toBe(true);
      expect(first?.getAttribute("content")).toBe(WELCOME_THEME_COLOR);
      pageMeta.remove();
    });

    it("does nothing in a normal browser tab, after the Welcome was seen, or on share target launches", () => {
      runInitScript();
      expect(document.documentElement.dataset.pwaWelcome).toBeUndefined();

      mockMedia({ standalone: true });
      window.sessionStorage.setItem(WELCOME_SEEN_KEY, "1");
      runInitScript();
      expect(document.documentElement.dataset.pwaWelcome).toBeUndefined();

      window.sessionStorage.clear();
      for (const path of ["/share?url=https%3A%2F%2Fexample.com", "/share/quick"]) {
        window.history.replaceState({}, "", path);
        runInitScript();
        expect(document.documentElement.dataset.pwaWelcome).toBeUndefined();
      }
      expect(welcomeThemeMetas()).toHaveLength(0);
    });

    it("previews with ?welcome=1 outside standalone mode", () => {
      window.history.replaceState({}, "", "/news?welcome=1");
      runInitScript();
      expect(document.documentElement.dataset.pwaWelcome).toBe("pending");
      expect(welcomeThemeMetas()).toHaveLength(1);
    });
  });

  it("stays hidden during normal browser visits without standalone mode or ?welcome=1", () => {
    render(<PwaWelcomeSplash />);

    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
    expect(window.sessionStorage.getItem(WELCOME_SEEN_KEY)).toBeNull();
  });

  it("plays once on standalone PWA cold start with only the logo, auto-exits and removes the welcome theme-color", () => {
    mockMedia({ standalone: true });
    runInitScript();
    expect(document.documentElement.dataset.pwaWelcome).toBe("pending");
    expect(welcomeThemeMetas()).toHaveLength(1);

    render(<PwaWelcomeSplash />);

    const splash = screen.getByTestId("pwa-welcome-splash");
    expect(splash.getAttribute("data-stage")).toBe("playing");
    expect(document.documentElement.dataset.pwaWelcome).toBe("playing");
    expect(window.sessionStorage.getItem(WELCOME_SEEN_KEY)).toBe("1");
    expect(splash.querySelector(".welcome-splash-bouncer")).not.toBeNull();
    expect(splash.textContent).toBe("");

    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "exiting",
    );
    expect(welcomeThemeMetas()).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
    expect(document.documentElement.dataset.pwaWelcome).toBeUndefined();
    expect(welcomeThemeMetas()).toHaveLength(0);
  });

  it("uses flight exit when [data-splash-target] exists with valid geometry", () => {
    mockMedia({ standalone: true });
    const targetSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    targetSvg.setAttribute("data-splash-target", "");
    document.body.appendChild(targetSvg);

    vi.spyOn(targetSvg, "getBoundingClientRect").mockReturnValue({
      top: 14,
      left: 16,
      width: 24,
      height: 20,
      right: 40,
      bottom: 34,
      x: 16,
      y: 14,
      toJSON: () => {},
    });

    render(<PwaWelcomeSplash />);
    const splash = screen.getByTestId("pwa-welcome-splash");
    expect(splash.getAttribute("data-stage")).toBe("playing");

    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });

    expect(splash.getAttribute("data-stage")).toBe("exiting");
    expect(splash.getAttribute("data-exit")).toBe("flight");

    const style = splash.getAttribute("style") ?? "";
    expect(style).toContain("--welcome-fly-x");
    expect(style).toContain("--welcome-fly-y");
    expect(style).toContain("--welcome-fly-s");
    expect(style).toContain("--welcome-fly-color");

    const flyX = splash.style.getPropertyValue("--welcome-fly-x");
    const flyY = splash.style.getPropertyValue("--welcome-fly-y");
    const flyS = splash.style.getPropertyValue("--welcome-fly-s");
    const flyColor = splash.style.getPropertyValue("--welcome-fly-color");

    expect(flyX).not.toBe("");
    expect(flyY).not.toBe("");
    expect(flyS).not.toBe("");
    expect(flyColor).not.toBe("");

    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();

    document.body.removeChild(targetSvg);
  });

  it("falls back to fade exit when no [data-splash-target] exists", () => {
    mockMedia({ standalone: true });

    render(<PwaWelcomeSplash />);
    const splash = screen.getByTestId("pwa-welcome-splash");
    expect(splash.getAttribute("data-stage")).toBe("playing");

    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });

    expect(splash.getAttribute("data-stage")).toBe("exiting");
    expect(splash.getAttribute("data-exit")).toBe("fade");

    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
  });

  it("does not replay within the same standalone session after already seen", () => {
    mockMedia({ standalone: true });
    window.sessionStorage.setItem(WELCOME_SEEN_KEY, "1");

    render(<PwaWelcomeSplash />);
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
  });

  it("skips the splash on share target launches so saving stays instant", () => {
    mockMedia({ standalone: true });

    for (const path of ["/share?url=https%3A%2F%2Fexample.com", "/share/quick"]) {
      window.history.replaceState({}, "", path);
      render(<PwaWelcomeSplash />);
      expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
      cleanup();
    }
    expect(window.sessionStorage.getItem(WELCOME_SEEN_KEY)).toBeNull();
  });

  it("detects iOS Safari navigator.standalone cold launches", () => {
    setIosStandalone(true);

    render(<PwaWelcomeSplash />);
    expect(screen.getByTestId("pwa-welcome-splash")).toBeTruthy();
    expect(window.sessionStorage.getItem(WELCOME_SEEN_KEY)).toBe("1");
  });

  it("previews anytime with ?welcome=1 even outside standalone mode", () => {
    window.sessionStorage.setItem(WELCOME_SEEN_KEY, "1");
    window.history.replaceState({}, "", "/news?welcome=1");

    render(<PwaWelcomeSplash />);
    expect(screen.getByTestId("pwa-welcome-splash")).toBeTruthy();
  });

  it("allows skipping early on tap/click or Escape key", () => {
    window.history.replaceState({}, "", "/?welcome=1");

    const { unmount } = render(<PwaWelcomeSplash />);
    fireEvent.click(screen.getByRole("button", { name: "Skip welcome screen" }));
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "exiting",
    );

    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
    unmount();

    window.history.replaceState({}, "", "/?welcome=1");
    render(<PwaWelcomeSplash />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "exiting",
    );
  });

  it("honors prefers-reduced-motion with the same hold and an 80ms fade exit", () => {
    mockMedia({ standalone: true, reducedMotion: true });

    render(<PwaWelcomeSplash />);
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "playing",
    );

    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "exiting",
    );

    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
  });
});
