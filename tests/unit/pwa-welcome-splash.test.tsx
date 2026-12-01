// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PwaWelcomeSplash } from "@/components/pwa/PwaWelcomeSplash";

const WELCOME_SEEN_KEY = "crisne:welcome-seen";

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
    window.history.replaceState({}, "", "/");
    setIosStandalone(undefined);
    vi.restoreAllMocks();
  });

  it("stays hidden during normal browser visits without standalone mode or ?welcome=1", () => {
    render(<PwaWelcomeSplash />);

    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
    expect(window.sessionStorage.getItem(WELCOME_SEEN_KEY)).toBeNull();
  });

  it("plays once on standalone PWA cold start with clean emblem, Facebook-style footer signature, and auto-exits", () => {
    mockMedia({ standalone: true });
    document.documentElement.dataset.pwaWelcome = "pending";

    render(<PwaWelcomeSplash />);

    const splash = screen.getByTestId("pwa-welcome-splash");
    expect(splash.getAttribute("data-stage")).toBe("playing");
    expect(document.documentElement.dataset.pwaWelcome).toBe("playing");
    expect(window.sessionStorage.getItem(WELCOME_SEEN_KEY)).toBe("1");

    const emblem = splash.querySelector("img.welcome-splash-emblem");
    expect(emblem?.getAttribute("src")).toBe("/pwa-icon-192.png?v=3");
    expect(screen.getByText("from")).toBeTruthy();
    expect(screen.getByText("CrisNe")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(650);
    });
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "exiting",
    );

    act(() => {
      vi.advanceTimersByTime(540);
    });
    expect(screen.queryByTestId("pwa-welcome-splash")).toBeNull();
    expect(document.documentElement.dataset.pwaWelcome).toBeUndefined();
  });

  it("uses flight exit when [data-splash-target] exists with valid geometry", () => {
    mockMedia({ standalone: true });
    const targetImg = document.createElement("img");
    targetImg.setAttribute("data-splash-target", "");
    document.body.appendChild(targetImg);

    vi.spyOn(targetImg, "getBoundingClientRect").mockReturnValue({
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
      vi.advanceTimersByTime(650);
    });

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
      vi.advanceTimersByTime(540);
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
      vi.advanceTimersByTime(650);
    });

    expect(splash.getAttribute("data-stage")).toBe("exiting");
    expect(splash.getAttribute("data-exit")).toBe("fade");

    act(() => {
      vi.advanceTimersByTime(540);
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
      vi.advanceTimersByTime(540);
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

  it("honors prefers-reduced-motion with accelerated hold and exit timings", () => {
    mockMedia({ standalone: true, reducedMotion: true });

    render(<PwaWelcomeSplash />);
    expect(screen.getByTestId("pwa-welcome-splash").getAttribute("data-stage")).toBe(
      "playing",
    );

    act(() => {
      vi.advanceTimersByTime(350);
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
