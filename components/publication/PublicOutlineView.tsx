import Link from "next/link";
import type { PublicOutlineDto } from "@/lib/publication/outline-adapter";
import { publicationLessonPath } from "@/lib/publication/paths";
import { PublicationShareActions } from "./PublicationShareActions";

/** Table of contents of a Topic or Section link (ADR-0037). */
export function PublicOutlineView({
  token,
  outline,
  markdown,
}: {
  token: string;
  outline: PublicOutlineDto;
  markdown: string;
}) {
  const metaParts = [outline.topicTitle, `${outline.lessonCount} bài`].filter(Boolean);
  // A Section link already carries the section name as its title
  const showSectionNames = !outline.topicTitle && outline.groups.some((group) => group.section !== null);

  return (
    <article>
      <p className="text-xs text-muted-foreground">{metaParts.join(" · ")}</p>
      <h1 className="mt-1.5 font-display text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
        {outline.title}
      </h1>
      {outline.description && (
        <p className="mt-2.5 text-base leading-relaxed text-muted-foreground">{outline.description}</p>
      )}

      <div className="mt-3">
        <PublicationShareActions title={outline.title} markdown={markdown} />
      </div>

      {outline.lessonCount === 0 && (
        <p className="mt-7 text-sm text-muted-foreground">Chưa có bài học nào có nội dung.</p>
      )}

      {outline.groups.map((group) => (
        <section key={group.section ?? "__none__"} className="mt-7">
          {showSectionNames && (
            <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {group.section ?? "Chung"}
            </h2>
          )}
          <ul className="mt-2 divide-y divide-border border-y border-border">
            {group.lessons.map((lesson) => (
              <li key={lesson.slug}>
                <Link
                  href={publicationLessonPath(token, lesson.slug)}
                  prefetch={false}
                  className="block py-3 transition-colors hover:text-[var(--editorial-accent)]"
                >
                  <span className="block text-sm font-medium sm:text-base">{lesson.title}</span>
                  {lesson.description && (
                    <span className="mt-0.5 block text-sm text-muted-foreground">{lesson.description}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}
