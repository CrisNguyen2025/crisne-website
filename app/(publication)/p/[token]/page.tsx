import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublication } from "@/lib/publication/load";
import { buildPublicOutlineMarkdown } from "@/lib/publication/markdown";
import { buildPublicationArticleMetadata } from "@/lib/publication/metadata";
import { publicationMarkdownPath } from "@/lib/publication/paths";
import { PublicLessonView } from "@/components/publication/PublicLessonView";
import { PublicNewsItemView } from "@/components/publication/PublicNewsItemView";
import { PublicOutlineView } from "@/components/publication/PublicOutlineView";

// Live content (ADR-0022) and a revoked link must die at once, so never cache this page
export const dynamic = "force-dynamic";

interface PublicationPageProps {
  params: Promise<{ token: string }>;
}

/** One lookup per request, shared by generateMetadata and the page. */
const loadCachedPublication = cache(loadPublication);

export async function generateMetadata({ params }: PublicationPageProps): Promise<Metadata> {
  const { token } = await params;
  const publication = await loadCachedPublication(token);
  if (!publication) return { title: "Không tìm thấy" };
  if (publication.type === "lesson" || publication.type === "outline") {
    const { title, description } = publication.type === "lesson" ? publication.lesson : publication.outline;
    return buildPublicationArticleMetadata(title, description, publicationMarkdownPath(token));
  }

  const { item } = publication;
  const description = item.tldr ?? undefined;
  return {
    title: item.title,
    description,
    alternates: { canonical: null, types: { "text/markdown": publicationMarkdownPath(token) } },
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
  const publication = await loadCachedPublication(token);
  if (!publication) notFound();

  if (publication.type === "lesson") {
    return <PublicLessonView lesson={publication.lesson} />;
  }
  if (publication.type === "outline") {
    const { outline } = publication;
    return (
      <PublicOutlineView token={token} outline={outline} markdown={buildPublicOutlineMarkdown(token, outline)} />
    );
  }
  return <PublicNewsItemView item={publication.item} />;
}
