// @vitest-environment jsdom
import { useRef } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  evaluateSwipeLock,
  evaluateSwipeRelease,
  useDigestSwipe,
  type DigestSwipeDirection,
} from "@/hooks/use-digest-swipe";

function dispatchPointer(
  target: EventTarget,
  type:
    | "pointerdown"
    | "pointermove"
    | "pointerup"
    | "pointercancel"
    | "lostpointercapture",
  opts: {
    clientX: number;
    clientY: number;
    pointerId?: number;
    pointerType?: string;
  }
) {
  const Base = typeof PointerEvent !== "undefined" ? PointerEvent : MouseEvent;
  const ev = new Base(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX,
    clientY: opts.clientY,
  });
  Object.defineProperty(ev, "pointerId", { value: opts.pointerId ?? 1 });
  Object.defineProperty(ev, "pointerType", {
    value: opts.pointerType ?? "touch",
  });
  target.dispatchEvent(ev);
}

function SwipeHarness({
  enabled = true,
  onSwipe,
}: {
  enabled?: boolean;
  onSwipe: (dir: DigestSwipeDirection) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useDigestSwipe({ stageRef, contentRef, enabled, onSwipe });

  return (
    <div ref={stageRef} data-testid="swipe-stage">
      <div ref={contentRef} data-testid="swipe-content">
        <p>Đoạn văn bản ôn nhẩm</p>
        <button type="button" data-testid="inside-button">
          Nút bên trong
        </button>
        <pre data-testid="inside-pre">const x = 1;</pre>
      </div>
    </div>
  );
}

describe("useDigestSwipe gesture guards and thresholds", () => {
  beforeEach(() => {
    vi.stubGlobal("innerWidth", 390);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(["child", "stage", "cancel"])(
    "handles touch capture loss on %s",
    (origin) => {
      const onSwipe = vi.fn();
      render(<SwipeHarness onSwipe={onSwipe} />);
      const stage = screen.getByTestId("swipe-stage");
      const child = screen.getByText("Đoạn văn bản ôn nhẩm");
      vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 390, 600)
      );
      dispatchPointer(child, "pointerdown", { clientX: 270, clientY: 200 });
      dispatchPointer(child, "pointermove", { clientX: 235, clientY: 200 });
      dispatchPointer(
        origin === "stage" ? stage : child,
        origin === "cancel" ? "pointercancel" : "lostpointercapture",
        { clientX: 200, clientY: 200 }
      );
      dispatchPointer(stage, "pointermove", { clientX: 95, clientY: 200 });
      dispatchPointer(stage, "pointerup", { clientX: 80, clientY: 200 });
      if (origin === "child") expect(onSwipe).toHaveBeenCalledWith("left");
      else expect(onSwipe).not.toHaveBeenCalled();
    }
  );

  it("evaluates axis lock (8px, 1.5x) and release threshold (20%) purely", () => {
    expect(evaluateSwipeLock(5, 2)).toBe("pending");
    expect(evaluateSwipeLock(9, 12)).toBe("ignore");
    expect(evaluateSwipeLock(12, 8)).toBe("drag");
    expect(evaluateSwipeRelease(77, 390)).toBeNull();
    expect(evaluateSwipeRelease(78, 390)).toBe("right");
    expect(evaluateSwipeRelease(-78, 390)).toBe("left");
  });

  it("handles edge guard, vertical scroll, pull-back cancel, multi-touch, interactive targets, and reduced motion", () => {
    const onSwipe = vi.fn();
    render(<SwipeHarness onSwipe={onSwipe} />);
    const stage = screen.getByTestId("swipe-stage");
    const content = screen.getByTestId("swipe-content");
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 390,
      top: 0,
      bottom: 600,
      width: 390,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Edge guard (<=24px and >=366px) ignored
    dispatchPointer(content, "pointerdown", { clientX: 16, clientY: 200 });
    dispatchPointer(stage, "pointermove", { clientX: 180, clientY: 200 });
    dispatchPointer(stage, "pointerup", { clientX: 180, clientY: 200 });
    expect(onSwipe).not.toHaveBeenCalled();

    // Vertical scroll ignored
    dispatchPointer(content, "pointerdown", { clientX: 180, clientY: 200 });
    dispatchPointer(stage, "pointermove", { clientX: 192, clientY: 220 });
    dispatchPointer(stage, "pointerup", { clientX: 280, clientY: 220 });
    expect(onSwipe).not.toHaveBeenCalled();

    // Interactive target & <pre> ignored
    dispatchPointer(screen.getByTestId("inside-button"), "pointerdown", {
      clientX: 120,
      clientY: 200,
    });
    dispatchPointer(stage, "pointermove", { clientX: 250, clientY: 200 });
    dispatchPointer(stage, "pointerup", { clientX: 250, clientY: 200 });
    dispatchPointer(screen.getByTestId("inside-pre"), "pointerdown", {
      clientX: 120,
      clientY: 200,
    });
    dispatchPointer(stage, "pointermove", { clientX: 250, clientY: 200 });
    dispatchPointer(stage, "pointerup", { clientX: 250, clientY: 200 });
    expect(onSwipe).not.toHaveBeenCalled();

    // Pull-back below 20% cancels
    dispatchPointer(content, "pointerdown", { clientX: 120, clientY: 200 });
    dispatchPointer(stage, "pointermove", { clientX: 230, clientY: 200 });
    expect(stage.dataset.swipeReady).toBe("true");
    dispatchPointer(stage, "pointerup", { clientX: 150, clientY: 200 });
    expect(onSwipe).not.toHaveBeenCalled();

    // Multi-touch cancels
    dispatchPointer(content, "pointerdown", {
      clientX: 120,
      clientY: 200,
      pointerId: 1,
    });
    dispatchPointer(stage, "pointermove", {
      clientX: 220,
      clientY: 200,
      pointerId: 1,
    });
    dispatchPointer(content, "pointerdown", {
      clientX: 160,
      clientY: 200,
      pointerId: 2,
    });
    dispatchPointer(stage, "pointerup", {
      clientX: 260,
      clientY: 200,
      pointerId: 1,
    });
    dispatchPointer(stage, "pointerup", {
      clientX: 260,
      clientY: 200,
      pointerId: 2,
    });
    expect(onSwipe).not.toHaveBeenCalled();

    // Valid right swipe + reduced motion skips transform animation
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation(() => ({ matches: true }))
    );
    dispatchPointer(content, "pointerdown", {
      clientX: 100,
      clientY: 200,
      pointerId: 3,
    });
    dispatchPointer(stage, "pointermove", {
      clientX: 210,
      clientY: 202,
      pointerId: 3,
    });
    expect(content.style.transform).toBe("");
    dispatchPointer(stage, "pointerup", {
      clientX: 210,
      clientY: 202,
      pointerId: 3,
    });
    expect(onSwipe).toHaveBeenCalledTimes(1);
    expect(onSwipe).toHaveBeenCalledWith("right");

    // Visibility hidden cancels active drag
    dispatchPointer(content, "pointerdown", {
      clientX: 100,
      clientY: 200,
      pointerId: 4,
    });
    dispatchPointer(stage, "pointermove", {
      clientX: 210,
      clientY: 200,
      pointerId: 4,
    });
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    dispatchPointer(stage, "pointerup", {
      clientX: 210,
      clientY: 200,
      pointerId: 4,
    });
    expect(onSwipe).toHaveBeenCalledTimes(1);
  });
});
