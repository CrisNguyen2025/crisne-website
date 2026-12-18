import { describe, expect, it } from "vitest";
import {
  clampView,
  getFitScale,
  getHiddenEdges,
  getOpeningView,
  isFitView,
  MAX_SCALE,
  panBy,
  resizeView,
  toggleZoom,
  toStagePoint,
  zoomAt,
} from "@/lib/roadmap/pan-zoom";

const stage = { width: 800, height: 300 };
const large = { width: 1600, height: 1200 };
const small = { width: 400, height: 200 };

describe("pan-zoom", () => {
  it("maps pointer moves to the axes of a stage turned 90° clockwise", () => {
    const rect = { left: 0, top: 10, right: 375 };
    const start = toStagePoint({ x: 200, y: 100 }, rect, true);
    expect(start).toEqual({ x: 90, y: 175 });
    // A finger moving down the screen moves right in the stage; moving left on screen moves down
    expect(toStagePoint({ x: 200, y: 130 }, rect, true).x - start.x).toBe(30);
    expect(toStagePoint({ x: 180, y: 100 }, rect, true).y - start.y).toBe(20);
    expect(toStagePoint({ x: 200, y: 100 }, rect, false)).toEqual({ x: 200, y: 90 });
  });

  it("never enlarges small content to fit and centres it", () => {
    expect(getFitScale(stage, small)).toBe(1);
    expect(clampView({ scale: 1, x: -50, y: 999 }, stage, small)).toEqual({ scale: 1, x: 200, y: 50 });
  });

  it("opens readable when fitting is too small, otherwise on the whole diagram", () => {
    expect(getOpeningView(stage, large)).toEqual({ scale: 1, x: -400, y: 0 });
    const medium = { width: 1000, height: 300 };
    expect(getOpeningView(stage, medium).scale).toBe(0.8);
  });

  it("keeps the content under the pointer while zooming", () => {
    const view = { scale: 1, x: -400, y: -300 };
    const point = { x: 250, y: 120 };
    const next = zoomAt(view, point, 1.5, stage, large);
    expect((point.x - next.x) / next.scale).toBeCloseTo((point.x - view.x) / view.scale);
    expect((point.y - next.y) / next.scale).toBeCloseTo((point.y - view.y) / view.scale);
  });

  it("limits zoom between fit and the maximum", () => {
    const view = getOpeningView(stage, large);
    expect(zoomAt(view, { x: 0, y: 0 }, 99, stage, large).scale).toBe(MAX_SCALE);
    expect(zoomAt(view, { x: 0, y: 0 }, 0.01, stage, large).scale).toBe(0.25);
  });

  it("does not let the content leave the stage", () => {
    const view = { scale: 1, x: 0, y: 0 };
    expect(panBy(view, { x: 500, y: 500 }, stage, large)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(panBy(view, { x: -9999, y: -9999 }, stage, large)).toEqual({ scale: 1, x: -800, y: -900 });
  });

  it("toggles between the whole diagram and a readable size", () => {
    const fit = toggleZoom(getOpeningView(stage, large), { x: 0, y: 0 }, stage, large);
    expect(isFitView(fit, stage, large)).toBe(true);
    expect(toggleZoom(fit, { x: 400, y: 150 }, stage, large).scale).toBe(1);
    // Already at its own size: zoom in instead of doing nothing
    expect(toggleZoom({ scale: 1, x: 200, y: 50 }, { x: 400, y: 150 }, stage, small).scale).toBe(2);
  });

  it("keeps the centre, or the fit, when the stage is rotated", () => {
    const portrait = { width: 300, height: 800 };
    const next = resizeView({ scale: 1, x: -400, y: -100 }, stage, portrait, large);
    expect(portrait.width / 2 - next.x).toBe(800);
    const fit = clampView({ scale: 0, x: 0, y: 0 }, stage, large);
    expect(isFitView(resizeView(fit, stage, portrait, large), portrait, large)).toBe(true);
  });

  it("lists the edges that still hide content", () => {
    expect(getHiddenEdges({ x: 0, y: 0 }, stage, large)).toBe("right bottom");
    expect(getHiddenEdges({ x: 800, y: 10 }, stage, large)).toBe("left top bottom");
    expect(getHiddenEdges({ x: 0, y: 0 }, stage, small)).toBe("");
  });
});
