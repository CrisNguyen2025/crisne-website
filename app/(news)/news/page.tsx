import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { isOwnerEmail } from "@/lib/auth/owner-access";
import { NEWS_PATH } from "@/lib/news/paths";
import { queryNewsFeed } from "@/lib/news/queries";
import {
  IngestStatusSchema,
  NewsContentTypeTagSchema,
  NewsFeedSortSchema,
  NewsFeedViewSchema,
  NewsOriginSchema,
  ReadStateSchema,
  SignalLevelSchema,
} from "@/lib/news/schemas";
import { listNewsSources } from "@/lib/news/sources";
import { listNewsTopicOptions } from "@/lib/news/topic-suggestion.server";
import { getGithubConnectorStatus } from "@/lib/connectors/github-service";
import { NewsFeedClient } from "@/components/news/NewsFeedClient";
import { PageViewTransition } from "@/components/ui/page-view-transition";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "News",
  description: "Kho tin tức kỹ thuật, RSS và tóm tắt chọn lọc tại CGent.",
};

function isDevOwnerBypass(): boolean {
  return process.env.NODE_ENV === "development" && process.env.DEV_OWNER_BYPASS === "true";
}

interface FeedIngestionPageProps {
  searchParams: Promise<{
    view?: string;
    origin?: string;
    tag?: string;
    contentType?: string;
    signal?: string;
    readState?: string;
    sourceId?: string;
    topic?: string;
    ingestStatus?: string;
    q?: string;
    sort?: string;
    item?: string;
  }>;
}

export default async function FeedIngestionPage({ searchParams }: FeedIngestionPageProps) {
  if (!isDevOwnerBypass()) {
    const session = await auth();
    if (!session?.user?.email || !isOwnerEmail(session.user.email)) {
      redirect(`/login?callbackUrl=${encodeURIComponent(NEWS_PATH)}`);
    }
  }

  const sp = await searchParams;
  const viewParsed = NewsFeedViewSchema.safeParse(sp.view);
  const originParsed = NewsOriginSchema.safeParse(sp.origin);
  const contentTypeParsed = NewsContentTypeTagSchema.safeParse(sp.contentType);
  const signalParsed = SignalLevelSchema.safeParse(sp.signal);
  const readStateParsed = ReadStateSchema.safeParse(sp.readState);
  const ingestStatusParsed = IngestStatusSchema.safeParse(sp.ingestStatus);
  const sortParsed = NewsFeedSortSchema.safeParse(sp.sort);

  const initialParams = {
    view: viewParsed.success ? viewParsed.data : ("inbox" as const),
    origin: originParsed.success ? originParsed.data : undefined,
    tag: sp.tag?.trim().toLowerCase() || undefined,
    contentType: contentTypeParsed.success ? contentTypeParsed.data : undefined,
    signalLevel: signalParsed.success ? signalParsed.data : undefined,
    readState: readStateParsed.success ? readStateParsed.data : undefined,
    sourceId: sp.sourceId?.trim() || undefined,
    topicSlug: sp.topic?.trim().toLowerCase() || undefined,
    ingestStatus: ingestStatusParsed.success ? ingestStatusParsed.data : undefined,
    q: sp.q?.trim() || undefined,
    sort: sortParsed.success ? sortParsed.data : ("latest" as const),
  };

  const workerConfigured = Boolean(process.env.NEWS_WORKER_URL?.trim());

  const [initialData, initialSources, initialTopics, githubStatus] = await Promise.all([
    queryNewsFeed({
      ...initialParams,
      limit: 60,
    }),
    listNewsSources(),
    listNewsTopicOptions(),
    getGithubConnectorStatus().catch(() => null),
  ]);
  const initialDetectedTech = githubStatus?.config.cachedDetectedTech ?? [];

  return (
    <PageViewTransition>
      <Suspense fallback={null}>
        <NewsFeedClient
          initialData={initialData}
          initialParams={initialParams}
          initialItemId={sp.item?.trim() || undefined}
          initialSources={initialSources}
          initialTopics={initialTopics}
          initialDetectedTech={initialDetectedTech}
          workerConfigured={workerConfigured}
        />
      </Suspense>
    </PageViewTransition>
  );
}
