import { prisma } from "@/lib/prisma";
import {
  buildNewsSearchText,
  computeTitleSimilarity,
  extractCanonicalEntityKey,
  extractReleaseEventFingerprint,
  normalizeTitleForCompare,
} from "./fingerprint";

export {
  buildNewsSearchText,
  computeTitleSimilarity,
  extractCanonicalEntityKey,
  extractReleaseEventFingerprint,
  normalizeTitleForCompare,
};

const DEFAULT_WINDOW_HOURS = 96;
const DEFAULT_SIMILARITY_THRESHOLD = 0.72;
const MIN_NORMALIZED_LENGTH = 15;

interface DuplicateCandidateRow {
  id: string;
  title: string | null;
  canonicalUrl: string | null;
  normalizedTitle: string | null;
}

function findFingerprintDuplicateId(
  candidates: readonly DuplicateCandidateRow[],
  targetFingerprint: string | null
): string | null {
  if (!targetFingerprint) return null;
  for (const candidate of candidates) {
    const candidateTitle = candidate.title ?? candidate.normalizedTitle ?? "";
    const candidateFingerprint = extractReleaseEventFingerprint(
      candidateTitle,
      candidate.canonicalUrl
    );
    if (candidateFingerprint && candidateFingerprint === targetFingerprint) {
      return candidate.id;
    }
  }
  return null;
}

function findBestTitleDuplicateId(
  candidates: readonly DuplicateCandidateRow[],
  normalized: string,
  threshold: number
): string | null {
  if (normalized.length < MIN_NORMALIZED_LENGTH) return null;
  let bestId: string | null = null;
  let bestScore = threshold;

  for (const candidate of candidates) {
    if (!candidate.normalizedTitle) continue;
    const score = computeTitleSimilarity(normalized, candidate.normalizedTitle);
    if (score >= bestScore) {
      bestScore = score;
      bestId = candidate.id;
    }
  }
  return bestId;
}

export async function findPossibleTitleDuplicate(params: {
  excludeId: string;
  title: string;
  canonicalUrl?: string | null;
  windowHours?: number;
  threshold?: number;
}): Promise<string | null> {
  const normalized = normalizeTitleForCompare(params.title);
  const targetFingerprint = extractReleaseEventFingerprint(
    params.title,
    params.canonicalUrl
  );
  if (normalized.length < MIN_NORMALIZED_LENGTH && !targetFingerprint) {
    return null;
  }

  const windowHours = params.windowHours ?? DEFAULT_WINDOW_HOURS;
  const threshold = params.threshold ?? DEFAULT_SIMILARITY_THRESHOLD;
  const cutoff = new Date(Date.now() - windowHours * 3_600_000);

  const candidates = await prisma.newsItem.findMany({
    where: {
      id: { not: params.excludeId },
      reviewStatus: { not: "dismissed" },
      normalizedTitle: { not: null },
      createdAt: { gte: cutoff },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      title: true,
      canonicalUrl: true,
      normalizedTitle: true,
    },
  });

  return (
    findBestTitleDuplicateId(candidates, normalized, threshold) ??
    findFingerprintDuplicateId(candidates, targetFingerprint)
  );
}
