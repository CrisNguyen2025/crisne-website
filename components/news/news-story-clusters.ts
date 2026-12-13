import { extractReleaseEventFingerprint } from "@/lib/news/fingerprint";
import type { NewsItemDto } from "@/lib/news/schemas";

export interface NewsStoryCluster {
  id: string;
  primary: NewsItemDto;
  related: NewsItemDto[];
}

function findTargetClusterIndex(
  item: NewsItemDto,
  fingerprint: string | null,
  clusterByItemId: Map<string, number>,
  clusterByExternalDupRoot: Map<string, number>,
  clusterByFingerprint: Map<string, number>
): number | undefined {
  if (item.possibleDuplicateOfId) {
    const byParent = clusterByItemId.get(item.possibleDuplicateOfId);
    if (byParent !== undefined) return byParent;
    const bySibling = clusterByExternalDupRoot.get(item.possibleDuplicateOfId);
    if (bySibling !== undefined) return bySibling;
  }
  if (fingerprint) {
    return clusterByFingerprint.get(fingerprint);
  }
  return undefined;
}

/**
 * Groups visible News feed cards deterministically with 0 LLM calls by
 * server-side `possibleDuplicateOfId` or matching `(techEntity, normalizedSemVer)` release fingerprint.
 */
export function groupNewsItemsByStory(
  items: readonly NewsItemDto[]
): NewsStoryCluster[] {
  const clusters: NewsStoryCluster[] = [];
  const clusterByItemId = new Map<string, number>();
  const clusterByExternalDupRoot = new Map<string, number>();
  const clusterByFingerprint = new Map<string, number>();

  for (const item of items) {
    const fingerprint = extractReleaseEventFingerprint(
      item.title,
      item.canonicalUrl
    );
    const targetIdx = findTargetClusterIndex(
      item,
      fingerprint,
      clusterByItemId,
      clusterByExternalDupRoot,
      clusterByFingerprint
    );

    if (targetIdx !== undefined) {
      clusters[targetIdx].related.push(item);
      clusterByItemId.set(item.id, targetIdx);
      continue;
    }

    const idx = clusters.length;
    clusters.push({ id: item.id, primary: item, related: [] });
    clusterByItemId.set(item.id, idx);
    if (item.possibleDuplicateOfId) {
      clusterByExternalDupRoot.set(item.possibleDuplicateOfId, idx);
    }
    if (fingerprint) {
      clusterByFingerprint.set(fingerprint, idx);
    }
  }

  return clusters;
}
