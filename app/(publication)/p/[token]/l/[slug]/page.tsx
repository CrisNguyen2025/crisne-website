import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicationLesson } from "@/lib/publication/load";
import { buildPublicationArticleMetadata } from "@/lib/publication/metadata";
import { publicationLessonMarkdownPath, publicationPath } from "@/lib/publication/paths";
import { PublicLessonView } from "@/components/publication/PublicLessonView";

// A revoked link must die at once, so never cache this page
export const dynamic = "force-dynamic";

interface PublicationLessonPageProps {
  params: Promise<{ token: string; slug: string }>;
}

const loadCachedLesson = cache(loadPublicationLesson);

export async function generateMetadata({ params }: PublicationLessonPageProps): Promise<Metadata> {
  const { token, slug } = await params;
  const publication = await loadCachedLesson(token, slug);
  if (!publication) return { title: "Không tìm thấy" };
  const { title, description } = publication.lesson;
  return buildPublicationArticleMetadata(title, description, publicationLessonMarkdownPath(token, slug));
}

export default async function PublicationLessonPage({ params }: PublicationLessonPageProps) {
  const { token, slug } = await params;
  const publication = await loadCachedLesson(token, slug);
  if (!publication) notFound();
  return <PublicLessonView lesson={publication.lesson} outlineHref={publicationPath(token)} />;
}
