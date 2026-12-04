import { ExternalLink } from "lucide-react";
import { EmphasisText } from "@/components/news/EmphasisText";
import type { PublicNewsItemDto } from "@/lib/publication/news-item-adapter";
import { dayjs } from "@/lib/roadmap/date-utils";
import { PublicationShareActions } from "./PublicationShareActions";

const SECTION_LABEL = "text-xs font-medium uppercase tracking-wide text-muted-foreground";

/** "nextjs.org · Tác giả · 06/10/2026": the source line shown above the title. */
export function formatPublicNewsMeta(
  item: Pick<PublicNewsItemDto, "domain" | "author" | "publishedAt">
): string {
  const date = item.publishedAt ? dayjs(item.publishedAt).format("DD/MM/YYYY") : null;
  return [item.domain, item.author, date].filter(Boolean).join(" · ");
}

function buildPublicNewsMarkdown(item: PublicNewsItemDto): string {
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

export function PublicNewsItemView({ item }: { item: PublicNewsItemDto }) {
  const markdown = buildPublicNewsMarkdown(item);
  return (
    <article>
      <p className="text-xs text-muted-foreground">{formatPublicNewsMeta(item)}</p>
      <h1 className="mt-1.5 font-display text-2xl font-semibold leading-tight text-foreground">
        {item.title}
      </h1>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {item.sourceHref && (
          <a
            href={item.sourceHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-accent active:scale-[0.98]"
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            Đọc bài gốc trên {item.domain}
          </a>
        )}
        <PublicationShareActions title={item.title} markdown={markdown} />
      </div>

      {item.tldr && (
        <section className="mt-6 border-l-2 border-[var(--editorial-accent)] pl-4">
          <h2 className={SECTION_LABEL}>TL;DR</h2>
          <p className="mt-1.5 text-base leading-relaxed text-foreground">{item.tldr}</p>
        </section>
      )}

      {item.whyItMatters && (
        <section className="mt-5 rounded-xl border border-border bg-muted/30 px-4 py-3">
          <h2 className={SECTION_LABEL}>Vì sao đáng chú ý</h2>
          <p className="mt-1 text-sm leading-relaxed text-foreground">{item.whyItMatters}</p>
        </section>
      )}

      {item.takeaways.length > 0 && (
        <section className="mt-7">
          <h2 className={SECTION_LABEL}>Ý chính</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-foreground">
            {item.takeaways.map((point, index) => (
              <li key={index}>
                <EmphasisText text={point} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {item.caveats.length > 0 && (
        <section className="mt-6 rounded-xl border border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] px-4 py-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--status-learning)]">
            Lưu ý & Hạn chế
          </h2>
          <ul className="mt-1.5 list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-foreground">
            {item.caveats.map((caveat, index) => (
              <li key={index}>{caveat}</li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-8 border-t border-border pt-4 text-xs text-muted-foreground">
        Tóm tắt tự động bằng AI từ bài gốc trên {item.domain}; có thể chưa chính xác. Nội dung thuộc về
        tác giả bài gốc.
      </p>
    </article>
  );
}
