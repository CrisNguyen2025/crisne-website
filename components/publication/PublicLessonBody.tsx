"use client";

import { useState } from "react";
import { ContentExpander } from "@/components/roadmap/ContentExpander";
import { MermaidDiagrams } from "@/components/roadmap/MermaidDiagrams";

/** Read-only Lesson HTML of a Publication, with its Mermaid code blocks drawn as diagrams. */
export function PublicLessonBody({ html }: { html: string }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  return (
    <>
      <div
        ref={setContainer}
        className="post-content-view editorial-prose prose dark:prose-invert mt-7 max-w-none"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <MermaidDiagrams container={container} html={html} />
      <ContentExpander container={container} />
    </>
  );
}
