import { loadPublicationLesson } from "@/lib/publication/load";
import { publicationMarkdownResponse } from "@/lib/publication/markdown-response";

export const dynamic = "force-dynamic";

/** Markdown of one Lesson inside a Topic or Section link (ADR-0037). */
export async function GET(_req: Request, context: { params: Promise<{ token: string; slug: string }> }) {
  const { token, slug } = await context.params;
  const publication = await loadPublicationLesson(token, slug);
  return publicationMarkdownResponse(publication?.lesson.markdown ?? null);
}
