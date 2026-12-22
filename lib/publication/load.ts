import { loadPublicLesson } from "./lesson-adapter";
import { loadPublicNewsItem } from "./news-item-adapter";
import { resolvePublication } from "./service";

/** Allowlisted content behind a token, for the page and the Markdown route. Unknown, revoked or hidden → null. */
export async function loadPublication(token: string) {
  const target = await resolvePublication(token);
  if (!target) return null;
  if (target.type === "lesson") {
    const lesson = await loadPublicLesson(target.id);
    return lesson ? ({ type: "lesson" as const, lesson }) : null;
  }
  const item = await loadPublicNewsItem(target.id);
  return item ? ({ type: "news_item" as const, item }) : null;
}
