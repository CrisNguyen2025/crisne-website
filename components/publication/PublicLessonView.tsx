import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import type { PublicLessonDto } from "@/lib/publication/lesson-adapter";
import { dayjs } from "@/lib/roadmap/date-utils";
import { PublicationShareActions } from "./PublicationShareActions";
import { PublicLessonBody } from "./PublicLessonBody";

export function PublicLessonView({
  lesson,
  outlineHref,
}: {
  lesson: PublicLessonDto;
  /** Set when the Lesson is read through a Topic or Section link: the way back to its outline. */
  outlineHref?: string;
}) {
  const metaParts = [
    lesson.topicTitle,
    lesson.section,
    `Cập nhật ${dayjs(lesson.updatedAt).format("DD/MM/YYYY")}`,
  ].filter(Boolean);

  return (
    <article>
      {outlineHref && (
        <Link
          href={outlineHref}
          prefetch={false}
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Mục lục
        </Link>
      )}
      <p className="text-xs text-muted-foreground">{metaParts.join(" · ")}</p>
      <h1 className="mt-1.5 font-display text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
        {lesson.title}
      </h1>
      {lesson.description && (
        <p className="mt-2.5 text-base leading-relaxed text-muted-foreground">
          {lesson.description}
        </p>
      )}

      <div className="mt-3">
        <PublicationShareActions title={lesson.title} markdown={lesson.markdown} />
      </div>

      {lesson.html ? (
        <PublicLessonBody html={lesson.html} />
      ) : (
        <p className="mt-7 text-sm text-muted-foreground">Bài học chưa có nội dung chi tiết.</p>
      )}

      {lesson.sources.length > 0 && (
        <section className="mt-8 border-t border-border pt-5">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Nguồn tham khảo
          </h2>
          <ul className="mt-2.5 space-y-2 text-sm">
            {lesson.sources.map((src) => (
              <li key={src.url} className="flex items-start gap-1.5">
                <ExternalLink
                  className="mt-1 size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground underline decoration-border underline-offset-2 transition-colors hover:text-[var(--editorial-accent)] hover:decoration-[var(--editorial-accent)]"
                >
                  {src.sourceTitle}
                </a>
                <span className="text-xs text-muted-foreground">({src.sourceName})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
