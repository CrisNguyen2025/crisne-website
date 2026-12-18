"use client";

import { useEffect, useId } from "react";
import { useTheme } from "@/components/theme-provider";

// Markdown writes the language on <code class="language-x">, the Lexical editor on <pre data-language>
const MERMAID_BLOCK_SELECTOR = 'pre > code.language-mermaid, pre[data-language="mermaid"]';

// Mermaid shrinks a diagram to the column width; below this share of its own size (16px text) it is
// unreadable, so a wide diagram on a phone keeps this width and its figure scrolls sideways instead
const MIN_DIAGRAM_SCALE = 0.6;

function keepReadableWidth(figure: HTMLElement): void {
  const svg = figure.querySelector("svg");
  const naturalWidth = Number.parseFloat(svg?.style.maxWidth ?? "");
  if (svg && Number.isFinite(naturalWidth)) {
    svg.style.minWidth = `${Math.round(naturalWidth * MIN_DIAGRAM_SCALE)}px`;
  }
}

/** Diagram source of a code block: `textContent` drops the <br> line breaks the Lexical editor writes. */
function blockSource(node: Node): string {
  let text = "";
  node.childNodes.forEach((child) => {
    if (child.nodeName === "BR") text += "\n";
    else if (child.nodeType === Node.TEXT_NODE) text += child.nodeValue ?? "";
    else text += blockSource(child);
  });
  return text;
}

function mermaidBlocks(container: HTMLElement): HTMLPreElement[] {
  const blocks = new Set<HTMLPreElement>();
  container.querySelectorAll(MERMAID_BLOCK_SELECTOR).forEach((el) => {
    const pre = el.closest("pre");
    if (pre) blocks.add(pre);
  });
  return [...blocks];
}

interface MermaidDiagramsProps {
  /** Element holding the Lesson HTML (set with dangerouslySetInnerHTML) */
  container: HTMLElement | null;
  /** The HTML in `container`: React replaces the content when it changes, so the diagrams are drawn again */
  html: string;
}

/**
 * Draws every `mermaid` code block in `container` as an SVG right after the block and hides the block.
 * Mermaid is only downloaded when the content has such a block; a block that fails to parse stays as code.
 */
export function MermaidDiagrams({ container, html }: MermaidDiagramsProps) {
  const { resolvedTheme } = useTheme();
  const idPrefix = useId().replace(/[^a-zA-Z0-9-]/g, "");

  useEffect(() => {
    if (!container || !html) return;
    const blocks = mermaidBlocks(container);
    if (blocks.length === 0) return;

    let cancelled = false;
    const drawn: { pre: HTMLPreElement; figure: HTMLElement }[] = [];

    const draw = async () => {
      const { default: mermaid } = await import("mermaid");
      if (cancelled) return;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: resolvedTheme === "dark" ? "dark" : "neutral",
      });
      for (const [index, pre] of blocks.entries()) {
        try {
          const { svg } = await mermaid.render(`mermaid-${idPrefix}-${index}`, blockSource(pre));
          if (cancelled) return;
          const figure = document.createElement("figure");
          figure.className = "mermaid-diagram";
          figure.innerHTML = svg;
          keepReadableWidth(figure);
          pre.after(figure);
          pre.hidden = true;
          drawn.push({ pre, figure });
        } catch {
          // Invalid diagram text: the code block stays visible so the Owner can see and fix it
        }
      }
    };
    void draw();

    return () => {
      cancelled = true;
      for (const { pre, figure } of drawn) {
        figure.remove();
        pre.hidden = false;
      }
    };
  }, [container, html, resolvedTheme, idPrefix]);

  return null;
}
