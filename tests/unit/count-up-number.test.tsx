// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CountUpNumber } from "@/components/ui/count-up-number";

const reducedMotion = vi.hoisted(() => ({ value: false as boolean | null }));

vi.mock("framer-motion", () => ({
  useReducedMotion: () => reducedMotion.value,
}));

describe("CountUpNumber", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  beforeEach(() => {
    reducedMotion.value = false;
  });

  it("hides the animated rolling odometer from screen readers and exposes the final value", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    const { container } = render(<CountUpNumber value={60} />);
    const animated = container.querySelector('[aria-hidden="true"]');
    expect(animated).not.toBeNull();
    expect(container.querySelector(".sr-only")?.textContent).toBe("60");

    const tracks = Array.from(container.querySelectorAll('[data-digit-track="true"]'));
    expect(tracks).toHaveLength(2);
    expect(tracks[0]?.getAttribute("data-digit-index")).toBe("6");
    // Trailing 0 on positive values rests at index 10 so 0->60 rolls cleanly and 59<->60 moves 1 slot
    expect(tracks[1]?.getAttribute("data-digit-index")).toBe("10");
  });

  it("shifts only one slot between 59 and 60 without rewinding", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    const { container, rerender } = render(<CountUpNumber value={60} />);
    act(() => {});
    rerender(<CountUpNumber value={59} />);

    const tracks = Array.from(container.querySelectorAll('[data-digit-track="true"]'));
    expect(tracks[0]?.getAttribute("data-digit-index")).toBe("5");
    expect(tracks[1]?.getAttribute("data-digit-index")).toBe("9");
  });

  it("renders the plain value without animation when the user prefers reduced motion", () => {
    reducedMotion.value = true;
    const { container } = render(<CountUpNumber value={42} />);
    expect(container.textContent).toBe("42");
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
  });
});
