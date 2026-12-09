// @vitest-environment jsdom
import React from "react";
import { renderToString } from "react-dom/server";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PwaWelcomeSplash } from "@/components/pwa/PwaWelcomeSplash";
import {
  PWA_WELCOME_INIT_SCRIPT,
  WELCOME_SEEN_KEY,
  WELCOME_THEME_COLOR,
  WELCOME_THEME_META_ATTR,
} from "@/components/pwa/pwa-welcome-init";

const HOLD_MS = 650;
const EXIT_MS = 540;
const REDUCED_HOLD_MS = 350;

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
      pageMeta.content = "#050505";
      document.head.appendChild(pageMeta);
      mockMedia({ standalone: true });

      runInitScript();

      expect(document.documentElement.dataset.pwaWelcome).toBe("pending");
      const first = document.head.querySelector('meta[name="theme-color"]');
      expect(first?.hasAttribute(WELCOME_THEME_META_ATTR)).toBe(true);
      expect(first?.getAttribute("content")).toBe("#07080C");
      expect(WELCOME_THEME_COLOR).toBe("#07080C");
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

  it("plays once on standalone PWA cold start with crisp vector CGent emblem, dark footer signature, and removes welcome theme-color on dismiss", () => {
    mockMedia({ standalone: true });
    runInitScript();
    expect(document.documentElement.dataset.pwaWelcome).toBe("pending");
    expect(welcomeThemeMetas()).toHaveLength(1);

    render(<PwaWelcomeSplash />);

    const splash = screen.getByTestId("pwa-welcome-splash");
    expect(splash.getAttribute("aria-label")).toBe("CGent welcome splash");
    expect(splash.getAttribute("data-stage")).toBe("playing");
    expect(document.documentElement.dataset.pwaWelcome).toBe("playing");
    expect(window.sessionStorage.getItem(WELCOME_SEEN_KEY)).toBe("1");

    const emblem = splash.querySelector("svg.welcome-splash-emblem");
    expect(emblem).toBeTruthy();
    const raster = splash.querySelector("img.welcome-splash-raster");
    expect(raster).toBeTruthy();
    expect(raster?.getAttribute("data-ready")).toBe("false");
    fireEvent.load(raster!);
    expect(raster?.getAttribute("data-ready")).toBe("true");
    expect(splash.querySelector(".welcome-splash-aura")).toBeTruthy();
    expect(screen.getByText("from")).toBeTruthy();
    expect(screen.getByText("CGent")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "exiting",
    );

    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
    expect(document.documentElement.dataset.pwaWelcome).toBeUndefined();
    expect(welcomeThemeMetas()).toHaveLength(0);
  });

  it("uses flight exit when [data-splash-target] exists with valid geometry", () => {
    mockMedia({ standalone: true });
    const targetImg = document.createElement("img");
    targetImg.setAttribute("data-splash-target", "");
    document.body.appendChild(targetImg);

    const rectSpy = vi.spyOn(targetImg, "getBoundingClientRect").mockReturnValue({
      top: 14,
      left: 16,
      width: 28,
      height: 28,
      right: 44,
      bottom: 42,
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

    expect(rectSpy).toHaveBeenCalledTimes(1);
    expect(splash.getAttribute("data-stage")).toBe("exiting");
    expect(splash.getAttribute("data-exit")).toBe("flight");

    const style = splash.getAttribute("style") ?? "";
    expect(style).toContain("--welcome-fly-x");
    expect(style).toContain("--welcome-fly-y");
    expect(style).toContain("--welcome-fly-s");

    const flyX = splash.style.getPropertyValue("--welcome-fly-x");
    const flyY = splash.style.getPropertyValue("--welcome-fly-y");
    const flyS = splash.style.getPropertyValue("--welcome-fly-s");

    expect(flyX).not.toBe("");
    expect(flyY).not.toBe("");
    expect(flyS).not.toBe("");

    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();

    document.body.removeChild(targetImg);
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

  it("preserves meta[data-pwa-welcome-theme] (#07080C) across React 19 hydration and removes it after exit", () => {
    const pageMeta = document.createElement("meta");
    pageMeta.name = "theme-color";
    pageMeta.content = "#ffffff";
    document.head.appendChild(pageMeta);

    window.history.replaceState({}, "", "/?welcome=1");
    runInitScript();
    expect(document.documentElement.dataset.pwaWelcome).toBe("pending");
    expect(welcomeThemeMetas()).toHaveLength(1);

    const container = document.createElement("div");
    container.innerHTML = renderToString(<PwaWelcomeSplash />);
    document.body.appendChild(container);

    render(<PwaWelcomeSplash />, { container, hydrate: true });

    const splash = screen.getByTestId("pwa-welcome-splash");
    expect(splash.getAttribute("data-stage")).toBe("playing");
    expect(document.documentElement.dataset.pwaWelcome).toBe("playing");

    const firstMeta = document.head.querySelector('meta[name="theme-color"]');
    expect(firstMeta?.hasAttribute(WELCOME_THEME_META_ATTR)).toBe(true);
    expect(firstMeta?.getAttribute("content")).toBe("#07080C");
    expect(welcomeThemeMetas()).toHaveLength(1);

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
    expect(
      document.head.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    ).toBe("#ffffff");

    cleanup();
    pageMeta.remove();
    container.remove();
  });

  it("honors prefers-reduced-motion with accelerated hold and 80ms fade exit", () => {
    mockMedia({ standalone: true, reducedMotion: true });

    render(<PwaWelcomeSplash />);
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "playing",
    );

    act(() => {
      vi.advanceTimersByTime(REDUCED_HOLD_MS);
    });
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "exiting",
    );

    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
  });

  it("waits up to 180ms grace when [data-news-flow-loader] is streaming, releases theme-color at 220ms, and enters 90ms handoff", async () => {
    mockMedia({ standalone: true });
    runInitScript();

    const loader = document.createElement("div");
    loader.setAttribute("data-news-flow-loader", "");
    document.body.appendChild(loader);

    render(<PwaWelcomeSplash />);
    const splash = screen.getByTestId("pwa-welcome-splash");
    expect(splash.getAttribute("data-stage")).toBe("playing");

    // At 650ms target isn't mounted yet, but loader is present -> stays in playing during grace
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(splash.getAttribute("data-stage")).toBe("playing");

    // Header target mounts 60ms later inside grace window
    const targetImg = document.createElement("img");
    targetImg.setAttribute("data-splash-target", "");
    vi.spyOn(targetImg, "getBoundingClientRect").mockReturnValue({
      top: 12,
      left: 16,
      width: 32,
      height: 32,
      right: 48,
      bottom: 44,
      x: 16,
      y: 12,
      toJSON: () => {},
    });

    await act(async () => {
      document.body.appendChild(targetImg);
      await Promise.resolve();
    });

    expect(splash.getAttribute("data-stage")).toBe("exiting");
    expect(splash.getAttribute("data-exit")).toBe("flight");
    expect(welcomeThemeMetas()).toHaveLength(1);

    // At +220ms into exiting, welcome theme-color is released early
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(welcomeThemeMetas()).toHaveLength(0);

    // At +450ms (230ms later), 90ms handoff phase begins
    act(() => {
      vi.advanceTimersByTime(230);
    });
    expect(document.documentElement.dataset.pwaWelcome).toBe("handoff");

    // At +540ms (90ms later), splash finishes and cleans up
    act(() => {
      vi.advanceTimersByTime(90);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
    expect(document.documentElement.dataset.pwaWelcome).toBeUndefined();

    loader.remove();
    targetImg.remove();
  });
});
