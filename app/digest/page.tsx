import { redirect } from "next/navigation";
import { getDigestOwnerKey } from "./auth";
import { loadDigestOverview } from "@/lib/roadmap/digest-queries";
import type { DigestOverview } from "@/lib/roadmap/digest-types";
import { DIGEST_PATH } from "@/lib/roadmap/paths";
import { DigestWorkspace } from "@/components/digest/DigestWorkspace";
import { PageViewTransition } from "@/components/ui/page-view-transition";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface DigestPageProps {
  searchParams: Promise<{
    topic?: string;
  }>;
}

export default async function DigestPage({ searchParams }: DigestPageProps) {
  const sp = await searchParams;
  const rawTopic = sp.topic?.trim().toLowerCase() || "";
  const callbackPath = rawTopic
    ? `${DIGEST_PATH}?topic=${encodeURIComponent(rawTopic)}`
    : DIGEST_PATH;

  const ownerKey = await getDigestOwnerKey();
  if (!ownerKey) {
    redirect(`/login?callbackUrl=${encodeURIComponent(callbackPath)}`);
  }

  let initialOverview: DigestOverview | null = null;
  let initialError: string | null = null;
  try {
    initialOverview = await loadDigestOverview({
      topicSlug: rawTopic || undefined,
    });
  } catch (error) {
    console.error("[Page /digest] Error:", error);
    initialError = "Không thể tải danh sách ôn tập.";
  }

  return (
    <PageViewTransition>
      <DigestWorkspace
        ownerKey={ownerKey}
        initialTopicSlug={rawTopic || undefined}
        initialOverview={initialOverview}
        initialError={initialError}
      />
    </PageViewTransition>
  );
}
