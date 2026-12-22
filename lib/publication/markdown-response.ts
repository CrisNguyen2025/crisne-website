const HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  Vary: "Accept",
};

/** Response of every Publication Markdown route; `null` is the same 404 for any missing link. */
export function publicationMarkdownResponse(markdown: string | null): Response {
  if (markdown === null) return new Response("Not found\n", { status: 404, headers: HEADERS });
  return new Response(`${markdown}\n`, { headers: HEADERS });
}
