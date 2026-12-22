import type { PublicNewsItemDto } from "@/lib/publication/news-item-adapter";
import { dayjs } from "@/lib/roadmap/date-utils";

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
