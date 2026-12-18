/** Geometry of the full screen diagram viewer. All values are px in the stage's own (unrotated) axes. */

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Content drawn at `scale`, its top-left corner at `x`, `y` of the stage */
export interface PanZoomView extends Point {
  scale: number;
}

export const MAX_SCALE = 3;
/** Below this share of its own size the text of a diagram is unreadable (16px text becomes < 10px) */
export const MIN_READABLE_SCALE = 0.6;

const FIT_TOLERANCE = 1.02;

/**
 * Maps a pointer position to the stage. A rotated stage is turned 90° clockwise: its x axis runs down
 * the screen and its y axis runs to the left. `rect` is the stage's bounding box on screen.
 */
export function toStagePoint(
  client: Point,
  rect: { left: number; top: number; right: number },
  isRotated: boolean
): Point {
  return isRotated
    ? { x: client.y - rect.top, y: rect.right - client.x }
    : { x: client.x - rect.left, y: client.y - rect.top };
}

/** Scale that shows the whole content, never larger than its own size */
export function getFitScale(stage: Size, content: Size): number {
  if (content.width <= 0 || content.height <= 0) return 1;
  return Math.min(1, stage.width / content.width, stage.height / content.height);
}

function clampAxis(offset: number, stageLength: number, contentLength: number): number {
  if (contentLength <= stageLength) return (stageLength - contentLength) / 2;
  return Math.min(0, Math.max(stageLength - contentLength, offset));
}

/** Keeps the scale between "fit" and the maximum, and the content inside the stage (centred when smaller) */
export function clampView(view: PanZoomView, stage: Size, content: Size): PanZoomView {
  const scale = Math.min(MAX_SCALE, Math.max(getFitScale(stage, content), view.scale));
  return {
    scale,
    x: clampAxis(view.x, stage.width, content.width * scale),
    y: clampAxis(view.y, stage.height, content.height * scale),
  };
}

export function panBy(view: PanZoomView, delta: Point, stage: Size, content: Size): PanZoomView {
  return clampView({ ...view, x: view.x + delta.x, y: view.y + delta.y }, stage, content);
}

/** Changes the scale while the content under `point` stays where it is */
export function zoomAt(
  view: PanZoomView,
  point: Point,
  scale: number,
  stage: Size,
  content: Size
): PanZoomView {
  const next = Math.min(MAX_SCALE, Math.max(getFitScale(stage, content), scale));
  const ratio = next / view.scale;
  return clampView(
    {
      scale: next,
      x: point.x - (point.x - view.x) * ratio,
      y: point.y - (point.y - view.y) * ratio,
    },
    stage,
    content
  );
}

export function isFitView(view: PanZoomView, stage: Size, content: Size): boolean {
  return view.scale <= getFitScale(stage, content) * FIT_TOLERANCE;
}

/** Opens on the whole diagram, or on its top centre at its own size when fitting would be unreadable */
export function getOpeningView(stage: Size, content: Size): PanZoomView {
  const fit = getFitScale(stage, content);
  const scale = fit < MIN_READABLE_SCALE ? 1 : fit;
  return clampView({ scale, x: (stage.width - content.width * scale) / 2, y: 0 }, stage, content);
}

/** New view after the stage changes size: stays on "fit", otherwise keeps the same centre */
export function resizeView(
  view: PanZoomView,
  previous: Size,
  stage: Size,
  content: Size
): PanZoomView {
  const scale = isFitView(view, previous, content) ? getFitScale(stage, content) : view.scale;
  const ratio = scale / view.scale;
  return clampView(
    {
      scale,
      x: stage.width / 2 - (previous.width / 2 - view.x) * ratio,
      y: stage.height / 2 - (previous.height / 2 - view.y) * ratio,
    },
    stage,
    content
  );
}

/** Double tap: the whole diagram ↔ a readable size at the tapped point */
export function toggleZoom(
  view: PanZoomView,
  point: Point,
  stage: Size,
  content: Size
): PanZoomView {
  const fit = getFitScale(stage, content);
  if (!isFitView(view, stage, content)) return zoomAt(view, point, fit, stage, content);
  return zoomAt(view, point, fit * FIT_TOLERANCE < 1 ? 1 : 2, stage, content);
}

/** Edges that still hide content, as tokens for the `data-fade` attribute */
export function getHiddenEdges(offset: Point, stage: Size, content: Size): string {
  const edges: string[] = [];
  if (offset.x > 1) edges.push("left");
  if (offset.x + stage.width < content.width - 1) edges.push("right");
  if (offset.y > 1) edges.push("top");
  if (offset.y + stage.height < content.height - 1) edges.push("bottom");
  return edges.join(" ");
}
