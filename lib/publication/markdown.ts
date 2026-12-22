import type { PublicNewsItemDto } from "@/lib/publication/news-item-adapter";
import type { PublicOutlineDto } from "@/lib/publication/outline-adapter";
import { publicationLessonMarkdownPath } from "@/lib/publication/paths";
import { dayjs } from "@/lib/roadmap/date-utils";

// Absolute, so a pasted outline still leads to its Lessons
const SITE_URL = "https://crisne.blog";

/** "nextjs.org · Tác giả · 06/10/2026": the source line shown above the title. */
export function formatPublicNewsMeta(
  item: Pick<PublicNewsItemDto, "domain" | "author" | "publishedAt">
): string {
  const date = item.publishedAt ? dayjs(item.publishedAt).format("DD/MM/YYYY") : null;
  return [item.domain, item.author, date].filter(Boolean).join(" · ");
}

/** Markdown of a published News Item: the Copy Markdown button and `/p/<token>.md` share it. */
export function buildPublicNewsMarkdown(item: PublicNewsItemDto): string {
  const lines = [`# ${item.title}`, "", formatPublicNewsMeta(item)];
  if (item.sourceHref) lines.push("", `Nguồn: ${item.sourceHref}`);
  if (item.tldr) lines.push("", `> ${item.tldr}`);
  if (item.whyItMatters) lines.push("", "## Vì sao đáng chú ý", "", item.whyItMatters);
  if (item.takeaways.length > 0) {
    lines.push("", "## Ý chính", "", ...item.takeaways.map((point) => `- ${point}`));
  }
  if (item.caveats.length > 0) {
    lines.push("", "## Lưu ý & Hạn chế", "", ...item.caveats.map((caveat) => `- ${caveat}`));
  }
  return lines.join("\n").trim();
}

/** Table of contents of a Topic or Section link; each entry links to the Lesson's Markdown. */
export function buildPublicOutlineMarkdown(token: string, outline: PublicOutlineDto): string {
  const lines = [`# ${outline.title}`];
  if (outline.topicTitle) lines.push("", outline.topicTitle);
  if (outline.description) lines.push("", `> ${outline.description}`);
  for (const group of outline.groups) {
    if (!outline.topicTitle && group.section) lines.push("", `## ${group.section}`);
    lines.push("");
    for (const lesson of group.lessons) {
      const url = `${SITE_URL}${publicationLessonMarkdownPath(token, lesson.slug)}`;
      const summary = lesson.description ? `: ${lesson.description}` : "";
      lines.push(`- [${lesson.title}](${url})${summary}`);
    }
  }
  return lines.join("\n").trim();
}
