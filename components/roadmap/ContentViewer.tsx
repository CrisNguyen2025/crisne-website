"use client";

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Minus, Plus, RotateCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOverlay } from "@/components/ui/dialog";
import {
  getHiddenEdges,
  getOpeningView,
  isFitView,
  MAX_SCALE,
  panBy,
  type PanZoomView,
  type Point,
  resizeView,
  type Size,
  toggleZoom,
  toStagePoint,
  zoomAt,
} from "@/lib/roadmap/pan-zoom";

export type ContentKind = "table" | "diagram";

const KIND_LABEL: Record<ContentKind, string> = { table: "Bảng", diagram: "Sơ đồ" };

const ZOOM_STEP = 1.25;
const ARROW_PAN_PX = 60;
const DOUBLE_TAP_MS = 300;
const TAP_SLOP_PX = 10;
const DOUBLE_TAP_SLOP_PX = 32;
// One notch of a mouse wheel sends about 100, a trackpad pinch only a few px per event
const MAX_WHEEL_DELTA = 25;

const ARROW_PAN: Record<string, Point> = {
  ArrowLeft: { x: ARROW_PAN_PX, y: 0 },
  ArrowRight: { x: -ARROW_PAN_PX, y: 0 },
  ArrowUp: { x: 0, y: ARROW_PAN_PX },
  ArrowDown: { x: 0, y: -ARROW_PAN_PX },
};

function isPhonePortrait(): boolean {
  return window.innerWidth < 768 && window.innerHeight > window.innerWidth;
}

function getDiagramSize(source: HTMLElement): Size {
  const viewBox = source.querySelector("svg")?.getAttribute("viewBox") ?? "";
  const [, , width, height] = viewBox.split(/[\s,]+/).map(Number);
  return width > 0 && height > 0
    ? { width, height }
    : { width: source.scrollWidth || 1, height: source.scrollHeight || 1 };
}

/** Read-only copy of the block: the original stays in the Lesson, where React and MermaidDiagrams own it */
function cloneContent(source: HTMLElement, kind: ContentKind): Element | null {
  const clone = source.querySelector(kind === "table" ? "table" : "svg")?.cloneNode(true);
  if (!(clone instanceof Element)) return null;
  // Source chips are React buttons, a copy of them would do nothing
  clone.querySelectorAll("[data-provenance-ref]").forEach((el) => el.remove());
  // Only the width limits of the Lesson column go: Mermaid keeps its theme colours in the same attribute
  if (clone instanceof SVGElement) {
    clone.style.removeProperty("max-width");
    clone.style.removeProperty("min-width");
  }
  return clone;
}

interface StageProps {
  source: HTMLElement;
  isRotated: boolean;
}

function TableStage({ source }: StageProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState("");

  useLayoutEffect(() => {
    const clone = cloneContent(source, "table");
    if (clone) contentRef.current?.replaceChildren(clone);
  }, [source]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const updateEdges = () => {
      setEdges(
        getHiddenEdges(
          { x: scroller.scrollLeft, y: scroller.scrollTop },
          { width: scroller.clientWidth, height: scroller.clientHeight },
          { width: scroller.scrollWidth, height: scroller.scrollHeight }
        )
      );
    };
    // The overlay scroll lock compares the finger's screen direction with the scroll axes, which are
    // swapped when the viewer is rotated: keep scrollable touches away from its window listener
    const keepNativeScroll = (event: TouchEvent) => {
      const canScroll =
        scroller.scrollWidth > scroller.clientWidth + 1 ||
        scroller.scrollHeight > scroller.clientHeight + 1;
      if (canScroll) event.stopPropagation();
    };

    const observer = new ResizeObserver(updateEdges);
    observer.observe(scroller);
    scroller.addEventListener("scroll", updateEdges, { passive: true });
    scroller.addEventListener("touchmove", keepNativeScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", updateEdges);
      scroller.removeEventListener("touchmove", keepNativeScroll);
    };
  }, []);

  return (
    <div
      ref={scrollerRef}
      data-fade={edges}
      tabIndex={0}
      role="region"
      aria-label="Nội dung bảng"
      className="content-viewer-stage min-h-0 flex-1 overflow-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div
        ref={contentRef}
        className="content-viewer-table post-content-view editorial-prose prose dark:prose-invert max-w-none"
      />
    </div>
  );
}

interface DiagramState {
  stage: Size;
  view: PanZoomView;
}

function DiagramStage({ source, isRotated }: StageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef(new Map<number, Point>());
  const tapRef = useRef<{ start: Point; isTap: boolean; lastTap: (Point & { time: number }) | null }>({
    start: { x: 0, y: 0 },
    isTap: false,
    lastTap: null,
  });
  const [content] = useState(() => getDiagramSize(source));
  const [state, setState] = useState<DiagramState | null>(null);

  const changeView = (change: (view: PanZoomView, stage: Size) => PanZoomView) => {
    setState((prev) => prev && { ...prev, view: change(prev.view, prev.stage) });
  };

  useLayoutEffect(() => {
    const clone = cloneContent(source, "diagram");
    if (clone) contentRef.current?.replaceChildren(clone);
  }, [source]);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const stage = { width: el.clientWidth, height: el.clientHeight };
      if (stage.width === 0 || stage.height === 0) return;
      setState((prev) => ({
        stage,
        view: prev
          ? resizeView(prev.view, prev.stage, stage, content)
          : getOpeningView(stage, content),
      }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [content]);

  // React registers wheel listeners as passive, and Ctrl + wheel must not zoom the page
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = toStagePoint(
        { x: event.clientX, y: event.clientY },
        el.getBoundingClientRect(),
        isRotated
      );
      const delta = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, event.deltaY));
      setState(
        (prev) =>
          prev && {
            ...prev,
            view:
              event.ctrlKey || event.metaKey
                ? zoomAt(prev.view, point, prev.view.scale * Math.exp(-delta / 100), prev.stage, content)
                : panBy(prev.view, { x: -event.deltaX, y: -event.deltaY }, prev.stage, content),
          }
      );
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [content, isRotated]);

  const getPoint = (event: ReactPointerEvent<HTMLDivElement>): Point =>
    toStagePoint(
      { x: event.clientX, y: event.clientY },
      event.currentTarget.getBoundingClientRect(),
      isRotated
    );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = getPoint(event);
    pointersRef.current.set(event.pointerId, point);
    tapRef.current.start = point;
    tapRef.current.isTap = pointersRef.current.size === 1;
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointers = pointersRef.current;
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const point = getPoint(event);
    const { start } = tapRef.current;
    if (Math.hypot(point.x - start.x, point.y - start.y) > TAP_SLOP_PX) tapRef.current.isTap = false;

    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, point);
    if (!other) {
      const delta = { x: point.x - previous.x, y: point.y - previous.y };
      changeView((view, stage) => panBy(view, delta, stage, content));
      return;
    }

    // Two fingers: zoom around their middle, and follow it when both move together
    const before = Math.hypot(previous.x - other.x, previous.y - other.y);
    const after = Math.hypot(point.x - other.x, point.y - other.y);
    const middle = { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 };
    const delta = { x: (point.x - previous.x) / 2, y: (point.y - previous.y) / 2 };
    const ratio = before > 0 ? after / before : 1;
    changeView((view, stage) =>
      zoomAt(panBy(view, delta, stage, content), middle, view.scale * ratio, stage, content)
    );
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.delete(event.pointerId)) return;
    const tap = tapRef.current;
    if (event.type !== "pointerup" || !tap.isTap) {
      tap.lastTap = null;
      return;
    }
    const point = getPoint(event);
    const { lastTap } = tap;
    const isDoubleTap =
      lastTap !== null &&
      event.timeStamp - lastTap.time < DOUBLE_TAP_MS &&
      Math.hypot(point.x - lastTap.x, point.y - lastTap.y) < DOUBLE_TAP_SLOP_PX;
    tap.lastTap = isDoubleTap ? null : { ...point, time: event.timeStamp };
    if (isDoubleTap) changeView((view, stage) => toggleZoom(view, point, stage, content));
  };

  const zoomTo = (getScale: (scale: number) => number) => {
    changeView((view, stage) =>
      zoomAt(
        view,
        { x: stage.width / 2, y: stage.height / 2 },
        getScale(view.scale),
        stage,
        content
      )
    );
  };
  const zoomIn = () => zoomTo((scale) => scale * ZOOM_STEP);
  const zoomOut = () => zoomTo((scale) => scale / ZOOM_STEP);
  const fitToStage = () => zoomTo(() => 0);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const pan = ARROW_PAN[event.key];
    if (pan) changeView((view, stage) => panBy(view, pan, stage, content));
    else if (event.key === "+" || event.key === "=") zoomIn();
    else if (event.key === "-") zoomOut();
    else if (event.key === "0") fitToStage();
    else return;
    event.preventDefault();
  };

  const view = state?.view ?? { scale: 1, x: 0, y: 0 };
  const isFit = state !== null && isFitView(view, state.stage, content);
  const drawn = { width: content.width * view.scale, height: content.height * view.scale };
  const edges = state ? getHiddenEdges({ x: -view.x, y: -view.y }, state.stage, drawn) : "";

  return (
    <>
      <div
        ref={stageRef}
        data-fade={edges}
        tabIndex={0}
        role="region"
        aria-label="Sơ đồ, kéo để di chuyển, phím + và - để phóng to hoặc thu nhỏ"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={handleKeyDown}
        className="content-viewer-stage relative min-h-0 flex-1 cursor-grab touch-none select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing"
      >
        <div
          ref={contentRef}
          className="content-viewer-diagram absolute left-0 top-0"
          style={{
            width: drawn.width,
            height: drawn.height,
            transform: `translate(${view.x}px, ${view.y}px)`,
          }}
        />
      </div>
      <div className="flex shrink-0 items-center justify-center gap-2 border-t border-border py-1.5">
        <Button variant="ghost" size="icon-lg" onClick={zoomOut} disabled={isFit} aria-label="Thu nhỏ">
          <Minus />
        </Button>
        <span className="min-w-12 text-center text-sm tabular-nums text-muted-foreground" aria-live="polite">
          {Math.round(view.scale * 100)}%
        </span>
        <Button
          variant="ghost"
          size="icon-lg"
          onClick={zoomIn}
          disabled={view.scale >= MAX_SCALE}
          aria-label="Phóng to"
        >
          <Plus />
        </Button>
        <Button variant="ghost" size="lg" onClick={fitToStage} disabled={isFit}>
          Vừa khung
        </Button>
      </div>
    </>
  );
}

interface ContentViewerProps {
  /** Block of the Lesson content to show: the table wrapper or the diagram figure */
  source: HTMLElement;
  kind: ContentKind;
  onClose: () => void;
}

/**
 * Full screen view of a table or diagram. On a phone held upright, wide content is turned 90° with CSS:
 * the installed app is locked to portrait (app/manifest.ts), so turning the phone alone does nothing.
 */
export function ContentViewer({ source, kind, onClose }: ContentViewerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [isLandscape, setIsLandscape] = useState(() => {
    const size =
      kind === "diagram"
        ? getDiagramSize(source)
        : { width: source.scrollWidth, height: source.clientWidth };
    return size.width > size.height;
  });
  const [canRotate, setCanRotate] = useState(isPhonePortrait);
  const isRotated = canRotate && isLandscape;
  useOverlay(true, onClose);

  // Layout effect: close() must run while the dialog is still in the page to give focus back
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    closeButtonRef.current?.focus();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    const handleResize = () => setCanRotate(isPhonePortrait());
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const label = KIND_LABEL[kind];
  const Stage = kind === "table" ? TableStage : DiagramStage;

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-label={`${label} toàn màn hình`}
      data-rotated={isRotated || undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="content-viewer flex flex-col bg-card text-card-foreground"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border py-1.5 pl-4 pr-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{label}</span>
        {canRotate && (
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={() => setIsLandscape((prev) => !prev)}
            aria-label={isRotated ? "Xem dọc" : "Xem ngang"}
          >
            <RotateCw />
          </Button>
        )}
        <Button
          ref={closeButtonRef}
          variant="ghost"
          size="icon-lg"
          onClick={onClose}
          aria-label="Đóng"
        >
          <X />
        </Button>
      </div>
      <Stage source={source} isRotated={isRotated} />
    </dialog>
  );
}
