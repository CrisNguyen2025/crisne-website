import { loadPublication } from "@/lib/publication/load";
import { buildPublicNewsMarkdown, buildPublicOutlineMarkdown } from "@/lib/publication/markdown";
import { publicationMarkdownResponse } from "@/lib/publication/markdown-response";

// Live content (ADR-0022) and a revoked link must die at once
export const dynamic = "force-dynamic";

/** Same allowlist as the `/p/<token>` page, served as Markdown through the rewrites in `next.config.ts`. */
export async function GET(_req: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const publication = await loadPublication(token);
  if (!publication) return publicationMarkdownResponse(null);

  if (publication.type === "lesson") return publicationMarkdownResponse(publication.lesson.markdown);
  if (publication.type === "outline") {
    return publicationMarkdownResponse(buildPublicOutlineMarkdown(token, publication.outline));
  }
  return publicationMarkdownResponse(buildPublicNewsMarkdown(publication.item));
}
