import { loadPublicLesson } from "./lesson-adapter";
import { loadPublicNewsItem } from "./news-item-adapter";
import { findLessonInScope, loadPublicOutline } from "./outline-adapter";
import { resolvePublication } from "./service";

async function loadLessonContent(lessonId: string) {
  const lesson = await loadPublicLesson(lessonId);
  return lesson ? ({ type: "lesson" as const, lesson }) : null;
}

/** Allowlisted content behind a token, for the page and the Markdown route. Unknown, revoked or hidden → null. */
export async function loadPublication(token: string) {
  const target = await resolvePublication(token);
  if (!target) return null;
  if (target.type === "lesson") return loadLessonContent(target.id);
  if (target.type === "news_item") {
    const item = await loadPublicNewsItem(target.id);
    return item ? ({ type: "news_item" as const, item }) : null;
  }
  const outline = await loadPublicOutline(target);
  return outline ? ({ type: "outline" as const, outline }) : null;
}

/** One Lesson of a Topic or Section link, `/p/<token>/l/<slug>`. Outside the link's scope → null. */
export async function loadPublicationLesson(token: string, lessonSlug: string) {
  const target = await resolvePublication(token);
  if (!target || target.type === "lesson" || target.type === "news_item") return null;
  const lessonId = await findLessonInScope(target, lessonSlug);
  return lessonId ? loadLessonContent(lessonId) : null;
}
