import { prisma } from "@/lib/prisma";

const DEFAULT_WINDOW_HOURS = 72;
const DEFAULT_SIMILARITY_THRESHOLD = 0.72;
const MIN_NORMALIZED_LENGTH = 15;

export function normalizeTitleForCompare(title: string): string {
  return title
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokenize(normalized: string): Set<string> {
  return new Set(normalized.split(/\s+/).filter(Boolean));
}

function charBigrams(normalized: string): string[] {
  const compact = normalized.replace(/\s+/g, "");
  if (compact.length < 2) return compact ? [compact] : [];
  const bigrams: string[] = [];
  for (let i = 0; i < compact.length - 1; i++) {
    bigrams.push(compact.slice(i, i + 2));
  }
  return bigrams;
}

function diceCoefficient(a: string, b: string): number {
  const bigramsA = charBigrams(a);
  const bigramsB = charBigrams(b);
  if (bigramsA.length === 0 || bigramsB.length === 0) return 0;

  const counts = new Map<string, number>();
  for (const bg of bigramsA) {
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }

  let matches = 0;
  for (const bg of bigramsB) {
    const count = counts.get(bg) ?? 0;
    if (count > 0) {
      matches++;
      counts.set(bg, count - 1);
    }
  }
  return (2 * matches) / (bigramsA.length + bigramsB.length);
}

function jaccardTokens(a: string, b: string): number {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function computeTitleSimilarity(titleA: string, titleB: string): number {
  const normA = normalizeTitleForCompare(titleA);
  const normB = normalizeTitleForCompare(titleB);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  return 0.5 * jaccardTokens(normA, normB) + 0.5 * diceCoefficient(normA, normB);
}

export function buildNewsSearchText(input: {
  title: string;
  tldr?: string | null;
  whyItMatters?: string | null;
  caveats?: readonly string[];
  domain?: string | null;
  author?: string | null;
  personalNote?: string | null;
  tags?: readonly string[];
}): string {
  const parts = [
    input.title,
    input.tldr ?? "",
    input.whyItMatters ?? "",
    ...(input.caveats ?? []),
    input.domain ?? "",
    input.author ?? "",
    input.personalNote ?? "",
    ...(input.tags ?? []),
  ];
  return parts
    .map((part) => normalizeTitleForCompare(part))
    .filter(Boolean)
    .join(" ")
    .slice(0, 4000);
}

export async function findPossibleTitleDuplicate(params: {
  excludeId: string;
  title: string;
  windowHours?: number;
  threshold?: number;
}): Promise<string | null> {
  const normalized = normalizeTitleForCompare(params.title);
  if (normalized.length < MIN_NORMALIZED_LENGTH) {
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
      normalizedTitle: true,
    },
  });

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

function extractGitHubEntityKey(parts: string[]): string | null {
  if (parts.length < 2) return null;
  const owner = parts[0].toLowerCase();
  const repo = parts[1].replace(/\.git$/i, "").toLowerCase();
  if (!owner || !repo) return null;
  const isIssueOrPr =
    (parts[2] === "issues" || parts[2] === "pull") && Boolean(parts[3]) && /^\d+$/.test(parts[3]);
  if (isIssueOrPr) {
    return `github:${owner}/${repo}#${parts[3]}`;
  }
  return parts.length === 2 ? `github:${owner}/${repo}` : null;
}

function extractYouTubeEntityKey(host: string, parts: string[], searchParams: URLSearchParams): string | null {
  if (host === "youtu.be") {
    return parts[0] ? `youtube:${parts[0]}` : null;
  }
  if (host !== "youtube.com" && host !== "m.youtube.com") return null;
  const videoParam = searchParams.get("v");
  if (videoParam) return `youtube:${videoParam}`;
  if (parts.length >= 2 && (parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed")) {
    return `youtube:${parts[1]}`;
  }
  return null;
}

function extractHuggingFaceEntityKey(parts: string[]): string | null {
  if (parts.length < 2) return null;
  const kind = parts[0].toLowerCase();
  const isTyped = kind === "datasets" || kind === "spaces" || kind === "papers";
  if (isTyped) {
    return parts[2] ? `hf:${kind}:${parts[1].toLowerCase()}/${parts[2].toLowerCase()}` : null;
  }
  return `hf:${parts[0].toLowerCase()}/${parts[1].toLowerCase()}`;
}

function extractPackageOrPaperEntityKey(host: string, parts: string[]): string | null {
  if (host === "arxiv.org" && parts.length >= 2 && (parts[0] === "abs" || parts[0] === "pdf")) {
    const rawId = parts[1].replace(/\.pdf$/i, "").replace(/v\d+$/i, "").toLowerCase();
    return rawId ? `arxiv:${rawId}` : null;
  }
  if (host === "npmjs.com" && parts[0] === "package" && parts[1]) {
    const pkgName = parts[1].startsWith("@") && parts[2] ? `${parts[1]}/${parts[2]}` : parts[1];
    return `npm:${pkgName.toLowerCase()}`;
  }
  if (host === "pypi.org" && parts[0] === "project" && parts[1]) {
    return `pypi:${parts[1].toLowerCase()}`;
  }
  return null;
}

/**
 * Extracts a cross-source canonical identifier for well-known developer platforms so links to the same
 * entity across aggregators/URL variants dedupe automatically.
 */
export function extractCanonicalEntityKey(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const parts = parsed.pathname.split("/").filter(Boolean);

  if (host === "github.com") return extractGitHubEntityKey(parts);
  if (host === "huggingface.co") return extractHuggingFaceEntityKey(parts);
  return (
    extractYouTubeEntityKey(host, parts, parsed.searchParams) ??
    extractPackageOrPaperEntityKey(host, parts)
  );
}
