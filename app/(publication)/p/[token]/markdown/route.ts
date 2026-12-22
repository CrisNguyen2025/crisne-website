import { loadPublication } from "@/lib/publication/load";
import { buildPublicNewsMarkdown } from "@/lib/publication/markdown";

// Live content (ADR-0022) and a revoked link must die at once
export const dynamic = "force-dynamic";

const HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  Vary: "Accept",
};

/** Same allowlist as the `/p/<token>` page, served as Markdown through the rewrites in `next.config.ts`. */
export async function GET(_req: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const publication = await loadPublication(token);
  if (!publication) return new Response("Not found\n", { status: 404, headers: HEADERS });

  const markdown =
    publication.type === "lesson"
      ? publication.lesson.markdown
      : buildPublicNewsMarkdown(publication.item);
  return new Response(`${markdown}\n`, { headers: HEADERS });
}
