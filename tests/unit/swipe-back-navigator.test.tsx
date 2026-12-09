// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { SwipeBackNavigator } from "@/components/ui/swipe-back-navigator";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
    transitionTypes?: string[];
  }) => {
    const props = { ...rest };
    delete props.prefetch;
    delete props.transitionTypes;
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  },
}));

function makeTouch(target: EventTarget, clientX: number, clientY: number, identifier = 1): Touch {
  return {
    identifier,
    target,
    clientX,
    clientY,
    screenX: clientX,
    screenY: clientY,
    pageX: clientX,
    pageY: clientY,
    radiusX: 1,
    radiusY: 1,
    rotationAngle: 0,
    force: 1,
  } as Touch;
}

function makeTouchList(touches: Touch[]): TouchList {
  const list = [...touches] as unknown as TouchList & { item: (index: number) => Touch | null };
  list.item = (index: number) => touches[index] ?? null;
  return list;
}

function dispatchTouch(
  target: EventTarget,
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  touches: Touch[],
  changedTouches: Touch[] = touches
): TouchEvent {
  const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
  const touchList = makeTouchList(touches);
  const changedList = makeTouchList(changedTouches);
  Object.defineProperty(event, "touches", { value: touchList });
  Object.defineProperty(event, "changedTouches", { value: changedList });
  Object.defineProperty(event, "targetTouches", { value: touchList });
  target.dispatchEvent(event);
  return event;
}

describe("SwipeBackNavigator", () => {
  let perfTime = 100;

  beforeEach(() => {
    perfTime = 100;
    vi.spyOn(performance, "now").mockImplementation(() => perfTime);
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 1023px)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it("prevents default on horizontal lock and triggers navigation on ready touchend", () => {
    const { container } = render(<SwipeBackNavigator href="/ai-agent" label="Về AI" />);
    const link = container.querySelector('a[href="/ai-agent"]') as HTMLAnchorElement;
    const onLinkClick = vi.fn((e: MouseEvent) => e.preventDefault());
    link.addEventListener("click", onLinkClick);

    const surface = document.createElement("div");
    document.body.appendChild(surface);

    const tStart = makeTouch(surface, 100, 300);
    dispatchTouch(surface, "touchstart", [tStart]);

    perfTime += 20;
    const lockMove = dispatchTouch(surface, "touchmove", [makeTouch(surface, 120, 302)]);
    expect(lockMove.defaultPrevented).toBe(true);

    perfTime += 20;
    dispatchTouch(surface, "touchmove", [makeTouch(surface, 160, 304)]);
    const layer = container.querySelector("[data-ready]") as HTMLDivElement;
    expect(layer.dataset.ready).toBe("true");
    expect(layer.style.visibility).toBe("visible");

    perfTime += 20;
    dispatchTouch(surface, "touchend", [], [makeTouch(surface, 160, 304)]);

    expect(onLinkClick).toHaveBeenCalledTimes(1);
    expect(layer.style.visibility).toBe("hidden");
    expect(layer.dataset.ready).toBe("false");
    surface.remove();
  });

  it("triggers quick flicks based on recent velocity even after pausing at touchstart", () => {
    const { container } = render(<SwipeBackNavigator href="/ai-agent" label="Về AI" />);
    const link = container.querySelector('a[href="/ai-agent"]') as HTMLAnchorElement;
    const onLinkClick = vi.fn((e: MouseEvent) => e.preventDefault());
    link.addEventListener("click", onLinkClick);

    const surface = document.createElement("div");
    document.body.appendChild(surface);

    dispatchTouch(surface, "touchstart", [makeTouch(surface, 100, 300)]);
    // User rests thumb briefly before flicking right 36px in 20ms
    perfTime += 350;
    dispatchTouch(surface, "touchmove", [makeTouch(surface, 118, 301)]);
    perfTime += 20;
    dispatchTouch(surface, "touchmove", [makeTouch(surface, 136, 302)]);
    perfTime += 10;
    dispatchTouch(surface, "touchend", [], [makeTouch(surface, 136, 302)]);

    expect(onLinkClick).toHaveBeenCalledTimes(1);
    surface.remove();
  });

  it("executes when touchcancel fires after swipe already became ready and tab is visible", () => {
    const { container } = render(<SwipeBackNavigator href="/ai-agent" label="Về AI" />);
    const link = container.querySelector('a[href="/ai-agent"]') as HTMLAnchorElement;
    const onLinkClick = vi.fn((e: MouseEvent) => e.preventDefault());
    link.addEventListener("click", onLinkClick);

    const surface = document.createElement("div");
    document.body.appendChild(surface);

    dispatchTouch(surface, "touchstart", [makeTouch(surface, 100, 300)]);
    perfTime += 20;
    dispatchTouch(surface, "touchmove", [makeTouch(surface, 162, 305)]);
    perfTime += 20;
    dispatchTouch(surface, "touchcancel", [], [makeTouch(surface, 162, 305)]);

    expect(onLinkClick).toHaveBeenCalledTimes(1);
    const layer = container.querySelector("[data-ready]") as HTMLDivElement;
    expect(layer.style.visibility).toBe("hidden");
    surface.remove();
  });

  it("cancels cleanly without navigating when touchcancel fires before ready", () => {
    vi.useFakeTimers();
    const { container } = render(<SwipeBackNavigator href="/ai-agent" label="Về AI" />);
    const link = container.querySelector('a[href="/ai-agent"]') as HTMLAnchorElement;
    const onLinkClick = vi.fn((e: MouseEvent) => e.preventDefault());
    link.addEventListener("click", onLinkClick);

    const surface = document.createElement("div");
    document.body.appendChild(surface);

    dispatchTouch(surface, "touchstart", [makeTouch(surface, 100, 300)]);
    perfTime += 20;
    dispatchTouch(surface, "touchmove", [makeTouch(surface, 130, 302)]);
    perfTime += 20;
    dispatchTouch(surface, "touchcancel", [], [makeTouch(surface, 130, 302)]);

    expect(onLinkClick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    const layer = container.querySelector("[data-ready]") as HTMLDivElement;
    expect(layer.style.visibility).toBe("hidden");
    vi.useRealTimers();
    surface.remove();
  });

  it("still finishes swipe when the touchstart target element detaches before touchend", () => {
    const { container } = render(<SwipeBackNavigator href="/ai-agent" label="Về AI" />);
    const link = container.querySelector('a[href="/ai-agent"]') as HTMLAnchorElement;
    const onLinkClick = vi.fn((e: MouseEvent) => e.preventDefault());
    link.addEventListener("click", onLinkClick);

    const detachedTarget = document.createElement("div");
    document.body.appendChild(detachedTarget);

    dispatchTouch(detachedTarget, "touchstart", [makeTouch(detachedTarget, 100, 300)]);
    perfTime += 20;
    dispatchTouch(detachedTarget, "touchmove", [makeTouch(detachedTarget, 162, 302)]);

    // Simulate React unmounting the touched element while the finger is still down
    detachedTarget.remove();

    perfTime += 20;
    // Dispatching touchend on detached node no longer bubbles to window,
    // so the direct target listener must catch it.
    dispatchTouch(detachedTarget, "touchend", [], [makeTouch(detachedTarget, 162, 302)]);

    expect(onLinkClick).toHaveBeenCalledTimes(1);
    const layer = container.querySelector("[data-ready]") as HTMLDivElement;
    expect(layer.style.visibility).toBe("hidden");
  });

  it("yields right-swipe gestures inside [data-swipe-card='true'] so NewsCard swipe-to-save works without navigating back", () => {
    const { container } = render(<SwipeBackNavigator href="/" label="Về CGent" />);
    const link = container.querySelector('a[href="/"]') as HTMLAnchorElement;
    const onLinkClick = vi.fn((e: MouseEvent) => e.preventDefault());
    link.addEventListener("click", onLinkClick);

    const card = document.createElement("article");
    card.dataset.swipeCard = "true";
    const title = document.createElement("span");
    card.appendChild(title);
    document.body.appendChild(card);

    dispatchTouch(title, "touchstart", [makeTouch(title, 60, 300)]);
    perfTime += 24;
    dispatchTouch(title, "touchmove", [makeTouch(title, 150, 302)]);
    perfTime += 24;
    dispatchTouch(title, "touchend", [], [makeTouch(title, 150, 302)]);

    expect(onLinkClick).not.toHaveBeenCalled();
    const layer = container.querySelector("[data-ready]") as HTMLDivElement;
    expect(layer.dataset.ready).toBe("false");
    card.remove();
  });
});
