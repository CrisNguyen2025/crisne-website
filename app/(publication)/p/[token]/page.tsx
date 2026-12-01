import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolvePublication } from "@/lib/publication/service";
import { loadPublicNewsItem } from "@/lib/publication/news-item-adapter";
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
  // Add a branch here per target type (Lesson later), each with its own allowlist adapter
  const item = await loadPublicNewsItem(target.id);
  return item ? { type: target.type, item } : null;
});

export async function generateMetadata({ params }: PublicationPageProps): Promise<Metadata> {
  const { token } = await params;
  const publication = await loadPublication(token);
  if (!publication) return { title: "Không tìm thấy" };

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

  return <PublicNewsItemView item={publication.item} />;
}
