"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type ContentKind, ContentViewer } from "./ContentViewer";

const BLOCK_SELECTOR = ".editorial-table-scroll, figure.mermaid-diagram";

interface ExpandableBlock {
  element: HTMLElement;
  /** Bar inserted right before `element`, holds the button */
  bar: HTMLElement;
  kind: ContentKind;
}

/** The block is cut off, or is a diagram shrunk below its own size */
function isCropped(element: HTMLElement, kind: ContentKind): boolean {
  if (element.scrollWidth > element.clientWidth + 1) return true;
  if (kind === "table") return false;
  const svg = element.querySelector("svg");
  const ownWidth = svg?.viewBox?.baseVal?.width ?? 0;
  return svg !== null && svg.getBoundingClientRect().width < ownWidth - 1;
}

function isSameList(a: ExpandableBlock[], b: ExpandableBlock[]): boolean {
  return a.length === b.length && a.every((block, index) => block.element === b[index].element);
}

function createBar(): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "content-expand-bar not-prose";
  return bar;
}

/** Removes the bars no longer needed and puts every other one right before its block */
function syncBars(current: ExpandableBlock[], next: ExpandableBlock[]): void {
  for (const block of current) {
    if (!next.includes(block)) block.bar.remove();
  }
  for (const { element, bar } of next) {
    if (element.previousElementSibling !== bar) element.before(bar);
  }
}

interface ContentExpanderProps {
  /** Element holding the Lesson HTML (set with dangerouslySetInnerHTML) */
  container: HTMLElement | null;
}

/** Adds an "expand" bar above every table and diagram of `container` that does not fit its column. */
export function ContentExpander({ container }: ContentExpanderProps) {
  const [blocks, setBlocks] = useState<ExpandableBlock[]>([]);
  const [opened, setOpened] = useState<ExpandableBlock | null>(null);

  useEffect(() => {
    if (!container || typeof ResizeObserver === "undefined") return;
    let current: ExpandableBlock[] = [];
    const observed = new Set<HTMLElement>();

    const scan = () => {
      const elements = [...container.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)];
      for (const element of observed) {
        if (elements.includes(element)) continue;
        resizeObserver.unobserve(element);
        observed.delete(element);
      }

      const next: ExpandableBlock[] = [];
      for (const element of elements) {
        if (!observed.has(element)) {
          observed.add(element);
          resizeObserver.observe(element);
        }
        const kind = element.tagName === "FIGURE" ? "diagram" : "table";
        if (!isCropped(element, kind)) continue;
        const known = current.find((block) => block.element === element);
        next.push(known ?? { element, bar: createBar(), kind });
      }

      syncBars(current, next);
      if (!isSameList(current, next)) setBlocks(next);
      current = next;
    };

    const resizeObserver = new ResizeObserver(scan);
    // Diagrams are drawn later, and React replaces the whole content when the Lesson is saved
    const mutationObserver = new MutationObserver(scan);
    mutationObserver.observe(container, { childList: true, subtree: true });
    scan();

    return () => {
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      for (const block of current) block.bar.remove();
      setBlocks([]);
    };
  }, [container]);

  return (
    <>
      {blocks.map((block, index) =>
        createPortal(
          <>
            <span>{block.kind === "table" ? "Bảng" : "Sơ đồ"}</span>
            <Button
              variant="ghost"
              onClick={() => setOpened(block)}
              aria-label={block.kind === "table" ? "Mở rộng bảng" : "Mở rộng sơ đồ"}
            >
              <Maximize2 data-icon="inline-start" />
              Mở rộng
            </Button>
          </>,
          block.bar,
          `${block.kind}-${index}`
        )
      )}
      {opened && (
        <ContentViewer
          source={opened.element}
          kind={opened.kind}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}
