import type { Metadata } from "next";

/** Link preview of a Lesson or an outline; `markdownPath` advertises the agent form. */
export function buildPublicationArticleMetadata(
  title: string,
  description: string | null,
  markdownPath: string
): Metadata {
  const summary = description ?? undefined;
  return {
    title,
    description: summary,
    alternates: { canonical: null, types: { "text/markdown": markdownPath } },
    openGraph: { type: "article", title, description: summary },
    twitter: { card: "summary", title, description: summary },
  };
}
