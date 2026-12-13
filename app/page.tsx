import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import { auth } from '@/auth';
import { isOwnerEmail } from '@/lib/auth/owner-access';
import { computeNewsCounts } from '@/lib/news/queries';
import { findItemBySlug, resolveTopicGlobal } from '@/lib/roadmap/resolveRoadmap';
import { getPublicationHomeData } from '@/lib/roadmap/queries';
import { loadOwnerActionSignals } from '@/lib/roadmap/owner-signals';
import { PublicationHome } from '@/components/roadmap/PublicationHome';
import { PageViewTransition } from '@/components/ui/page-view-transition';
import { lessonPath, topicPath } from '@/lib/roadmap/paths';

// Real-time synchronization handled by PublicationHome via "roadmap:updated"

const SITE_URL = 'https://crisne.blog';

export const dynamic = 'force-dynamic';

function isDevOwnerBypass(): boolean {
  return process.env.NODE_ENV === 'development' && process.env.DEV_OWNER_BYPASS === 'true';
}

async function canReadOwnerMetrics(): Promise<boolean> {
  if (isDevOwnerBypass()) return true;
  try {
    const session = await auth();
    return isOwnerEmail(session?.user?.email);
  } catch {
    return false;
  }
}

export const metadata: Metadata = {
  title: 'CGent — Knowledge Base',
  description:
    'Tổng hợp các Topic và bài học kỹ thuật tại CGent.',
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    title: 'CGent — Knowledge Base',
    description:
      'Tổng hợp các Topic và bài học kỹ thuật tại CGent.',
  },
};

interface PageProps {
  searchParams: Promise<{
    topic?: string;
    item?: string;
    section?: string;
  }>;
}

async function resolveLegacyRedirectUrl(
  topic: string,
  item?: string,
  section?: string,
): Promise<string | null> {
  const topicRes = await resolveTopicGlobal(topic);
  if (topicRes.kind === 'redirect') {
    const query = section ? `?section=${encodeURIComponent(section)}` : '';
    return `${topicPath(topicRes.toSlug)}${query}`;
  }
  if (topicRes.kind !== 'found') return null;

  if (item) {
    const resolvedItem = await findItemBySlug(topicRes.topic.id, item);
    if (resolvedItem?.slug) {
      return lessonPath(topicRes.topic.slug, resolvedItem.slug);
    }
  }
  const query = section ? `?section=${encodeURIComponent(section)}` : '';
  return `${topicPath(topicRes.topic.slug)}${query}`;
}

export default async function Home({ searchParams }: PageProps) {
  const { topic, item, section } = await searchParams;

  if (topic) {
    const redirectUrl = await resolveLegacyRedirectUrl(topic, item, section);
    if (redirectUrl) permanentRedirect(redirectUrl);
  }

  const [data, isOwner] = await Promise.all([
    getPublicationHomeData(),
    canReadOwnerMetrics(),
  ]);

  const [newsCounts, ownerActionSignals] = isOwner
    ? await Promise.all([
        computeNewsCounts(),
        loadOwnerActionSignals({ limit: 5 }),
      ])
    : [null, undefined];
  const newsMetrics = newsCounts
    ? {
        inbox: newsCounts.inbox,
        saved: newsCounts.saved,
        total: newsCounts.total,
      }
    : undefined;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'CGent — Knowledge Base',
    url: SITE_URL,
    description: 'Tổng hợp các Topic và bài học kỹ thuật tại CGent.',
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: data.topics.map((t, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: t.title,
        url: `${SITE_URL}${topicPath(t.slug)}`,
      })),
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PageViewTransition>
        <PublicationHome
          topics={data.topics}
          recentLessons={data.recentLessons}
          totalLessons={data.totalLessons}
          newsMetrics={newsMetrics}
          ownerActionSignals={ownerActionSignals}
          initialCanWrite={isOwner}
        />
      </PageViewTransition>
    </>
  );
}
