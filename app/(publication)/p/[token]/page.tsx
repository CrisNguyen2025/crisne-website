import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolvePublication } from "@/lib/publication/service";
import { loadPublicLesson } from "@/lib/publication/lesson-adapter";
import { loadPublicNewsItem } from "@/lib/publication/news-item-adapter";
import { PublicLessonView } from "@/components/publication/PublicLessonView";
import { PublicNewsItemView } from "@/components/publication/PublicNewsItemView";

// Live content (ADR-0022) and a revoked link must die at once, so never cache this page
export const dynamic = "force-dynamic";

interface PublicationPageProps {
  params: Promise<{ token: string }>;
}

/** One lookup per request, shared by generateMetadata and the page. Unknown, revoked or hidden → null. */
const loadPublication = cache(async (token: string) => {
  const target = await resolvePublication(token);
  if (!target) return null;
  if (target.type === "lesson") {
    const lesson = await loadPublicLesson(target.id);
    return lesson ? ({ type: "lesson" as const, lesson }) : null;
  }
  const item = await loadPublicNewsItem(target.id);
  return item ? ({ type: "news_item" as const, item }) : null;
});

export async function generateMetadata({ params }: PublicationPageProps): Promise<Metadata> {
  const { token } = await params;
  const publication = await loadPublication(token);
  if (!publication) return { title: "Không tìm thấy" };

  if (publication.type === "lesson") {
    const { lesson } = publication;
    const description = lesson.description ?? undefined;
    return {
      title: lesson.title,
      description,
      alternates: { canonical: null },
      openGraph: {
        type: "article",
        title: lesson.title,
        description,
      },
      twitter: {
        card: "summary",
        title: lesson.title,
        description,
      },
    };
  }

  const { item } = publication;
  const description = item.tldr ?? undefined;
  return {
    title: item.title,
    description,
    alternates: { canonical: null },
    openGraph: {
      type: "article",
      title: item.title,
      description,
      images: item.thumbnailUrl ? [{ url: item.thumbnailUrl }] : undefined,
    },
    twitter: {
      card: item.thumbnailUrl ? "summary_large_image" : "summary",
      title: item.title,
      description,
      images: item.thumbnailUrl ? [item.thumbnailUrl] : undefined,
    },
  };
}

export default async function PublicationPage({ params }: PublicationPageProps) {
  const { token } = await params;
  const publication = await loadPublication(token);
  if (!publication) notFound();

  if (publication.type === "lesson") {
    return <PublicLessonView lesson={publication.lesson} />;
  }
  return <PublicNewsItemView item={publication.item} />;
}
