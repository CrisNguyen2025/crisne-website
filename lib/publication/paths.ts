/**
 * Publication link routes (ADR-0022). Kept free of server imports: `middleware.ts` reads the prefix.
 * The trailing slash matters: `/p` alone would also match `/portfolio`.
 */
export const PUBLICATION_PATH_PREFIX = "/p/";

export function publicationPath(token: string): string {
  return `${PUBLICATION_PATH_PREFIX}${token}`;
}
