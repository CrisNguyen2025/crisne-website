/**
 * Publication link routes (ADR-0022). Kept free of server imports: `middleware.ts` reads the prefix.
 * The trailing slash matters: `/p` alone would also match `/portfolio`.
 */
export const PUBLICATION_PATH_PREFIX = "/p/";

export function publicationPath(token: string): string {
  return `${PUBLICATION_PATH_PREFIX}${token}`;
}

/** Markdown form of a Publication, for agents. `next.config.ts` also serves it for `Accept: text/markdown`. */
export function publicationMarkdownPath(token: string): string {
  return `${publicationPath(token)}.md`;
}

/** One Lesson of a Topic or Section link (ADR-0037); `/l/` keeps slugs clear of the `markdown` route. */
export function publicationLessonPath(token: string, lessonSlug: string): string {
  return `${publicationPath(token)}/l/${lessonSlug}`;
}

export function publicationLessonMarkdownPath(token: string, lessonSlug: string): string {
  return `${publicationLessonPath(token, lessonSlug)}.md`;
}
