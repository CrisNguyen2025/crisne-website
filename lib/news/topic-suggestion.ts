import type {
  NewsSourceTopicSuggestionDto,
  TopicSuggestionConfidence,
} from "./schemas";

export interface TopicCatalogEntry {
  slug: string;
  title: string;
  description?: string | null;
  sectionTitles?: string[];
  lessonTitles?: string[];
}

export interface FeedTopicSignal {
  feedTitle?: string | null;
  feedUrl?: string | null;
  domain?: string | null;
  folderName?: string | null;
  sampleTitles?: string[];
  sampleTags?: string[];
  provenanceCountsBySlug?: Record<string, number>;
  isAggregator?: boolean;
}

export interface RankedTopicSuggestions {
  suggestedTopics: NewsSourceTopicSuggestionDto[];
  recommendedTopicSlug: string | null;
}

const MAX_SUGGESTIONS = 3;
const MIN_SUGGESTION_SCORE = 0.22;
const HIGH_CONFIDENCE_FLOOR = 0.65;
const AUTO_RECOMMEND_MARGIN = 0.2;

const KNOWN_AGGREGATOR_HOSTS = new Set([
  "news.ycombinator.com",
  "tldr.tech",
  "lobste.rs",
  "reddit.com",
  "dev.to",
  "medium.com",
  "substack.com",
  "hashnode.com",
  "daily.dev",
  "hackernewsletter.com",
]);

const FEED_NOISE_TOKENS = new Set([
  "http",
  "https",
  "www",
  "com",
  "org",
  "net",
  "dev",
  "io",
  "app",
  "tech",
  "co",
  "vn",
  "rss",
  "atom",
  "xml",
  "json",
  "feed",
  "feeds",
  "blog",
  "blogs",
  "news",
  "newsroom",
  "release",
  "releases",
  "note",
  "notes",
  "changelog",
  "update",
  "updates",
  "tag",
  "tags",
  "commit",
  "commits",
  "index",
  "github",
  "youtube",
  "tiktok",
  "the",
  "and",
  "for",
  "from",
  "with",
  "into",
  "about",
  "official",
  "tin",
  "moi",
  "quan",
  "diem",
  "tip",
  "tutorial",
]);

const GENERIC_VOCAB_STOPWORDS = new Set([
  ...FEED_NOISE_TOKENS,
  "api",
  "web",
  "code",
  "data",
  "model",
  "models",
  "system",
  "systems",
  "guide",
  "tool",
  "tools",
  "service",
  "services",
  "server",
  "client",
  "core",
  "base",
  "modern",
  "new",
  "best",
  "bai",
  "hoc",
  "huong",
  "dan",
  "tong",
  "hop",
  "kien",
  "truc",
  "toan",
  "dien",
  "hien",
  "dai",
  "thiet",
  "ke",
  "ung",
  "dung",
  "van",
  "hanh",
  "toi",
  "uu",
  "phien",
  "ban",
  "gioi",
  "thieu",
  "chi",
  "tiet",
  "chien",
  "luoc",
  "mo",
  "hinh",
  "tang",
  "cung",
  "cac",
  "cua",
  "trong",
  "cho",
  "voi",
  "nhung",
  "mot",
  "khi",
  "nay",
  "tren",
  "qua",
  "den",
  "nhu",
  "tai",
  "duoc",
]);

const ALLOWED_TWO_CHAR_TOKENS = new Set(["ai", "ui", "ux", "db", "ci", "cd", "go", "os", "qa"]);

interface ExtractedTokenBag {
  tokens: Set<string>;
  compacts: Set<string>;
}

interface TopicMatchProfile {
  entry: TopicCatalogEntry;
  titleTokens: string[];
  titleCompact: string;
  slugCompact: string;
  vocabTokens: Set<string>;
}

function foldAscii(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
}

function compactAlnum(raw: string): string {
  return foldAscii(raw).replace(/[^a-z0-9]+/g, "");
}

function isMeaningfulToken(tok: string, stopSet: Set<string>): boolean {
  if (!tok || /^\d+$/.test(tok) || stopSet.has(tok)) return false;
  if (tok.length >= 3) return true;
  return ALLOWED_TWO_CHAR_TOKENS.has(tok);
}

function extractTokensFromText(raw: string | null | undefined, stopSet: Set<string>): ExtractedTokenBag {
  const tokens = new Set<string>();
  const compacts = new Set<string>();
  if (!raw) return { tokens, compacts };

  const folded = foldAscii(raw);
  const compoundMatches = folded.match(/[a-z0-9]+(?:[+#.-][a-z0-9]+)*/g) ?? [];

  for (const chunk of compoundMatches) {
    const compact = chunk.replace(/[^a-z0-9]+/g, "");
    if (compact.length >= 3 && !/^\d+$/.test(compact) && !stopSet.has(compact)) {
      compacts.add(compact);
    }
    const parts = chunk.split(/[^a-z0-9]+/);
    for (const part of parts) {
      if (isMeaningfulToken(part, stopSet)) {
        tokens.add(part);
      }
    }
  }

  return { tokens, compacts };
}

function mergeBags(bags: ExtractedTokenBag[]): ExtractedTokenBag {
  const tokens = new Set<string>();
  const compacts = new Set<string>();
  for (const bag of bags) {
    for (const tok of bag.tokens) tokens.add(tok);
    for (const comp of bag.compacts) compacts.add(comp);
  }
  return { tokens, compacts };
}

function extractUrlIdentity(
  feedUrl: string | null | undefined,
  domain: string | null | undefined
): { bag: ExtractedTokenBag; normalizedHost: string } {
  const segments: string[] = [];
  let normalizedHost = (domain ?? "").trim().toLowerCase().replace(/^www\./, "");

  if (feedUrl) {
    try {
      const parsed = new URL(feedUrl.trim());
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (!normalizedHost) normalizedHost = host;
      const pathParts = parsed.pathname.split("/").filter(Boolean);
      if (host === "github.com" && pathParts.length >= 2) {
        segments.push(pathParts[1]);
      } else {
        segments.push(...pathParts);
      }
    } catch {
      segments.push(feedUrl);
    }
  }

  if (normalizedHost && normalizedHost !== "github.com") {
    const hostLabels = normalizedHost.split(".").filter(Boolean);
    const stem = hostLabels.length >= 2 ? hostLabels.slice(0, -1).join(" ") : normalizedHost;
    segments.push(stem);
  }

  return {
    bag: extractTokensFromText(segments.join(" "), FEED_NOISE_TOKENS),
    normalizedHost,
  };
}

function buildTopicProfile(entry: TopicCatalogEntry): TopicMatchProfile {
  const titleBag = extractTokensFromText(entry.title, FEED_NOISE_TOKENS);
  const titleCompact = compactAlnum(entry.title);
  const slugCompact = compactAlnum(entry.slug);

  const vocabText = [
    entry.description ?? "",
    ...(entry.sectionTitles ?? []),
    ...(entry.lessonTitles ?? []),
  ].join(" ");
  const vocabBag = extractTokensFromText(vocabText, GENERIC_VOCAB_STOPWORDS);
  const vocabTokens = new Set<string>([...vocabBag.tokens, ...vocabBag.compacts]);
  for (const tok of titleBag.tokens) vocabTokens.delete(tok);
  vocabTokens.delete(titleCompact);

  return {
    entry,
    titleTokens: [...titleBag.tokens],
    titleCompact,
    slugCompact,
    vocabTokens,
  };
}

function scoreProvenance(
  slug: string,
  topicTitle: string,
  countsBySlug: Record<string, number> | undefined
): { score: number; reason: string | null } {
  if (!countsBySlug) return { score: 0, reason: null };
  const total = Object.values(countsBySlug).reduce((acc, n) => acc + (n > 0 ? n : 0), 0);
  const count = countsBySlug[slug] ?? 0;
  if (total <= 0 || count <= 0) return { score: 0, reason: null };

  const share = count / total;
  const pct = Math.round(share * 100);
  const score = 0.55 * share + Math.min(0.25, count * 0.05);
  return {
    score,
    reason: `${pct}% bài đã tích hợp (${count}/${total}) thuộc Topic ${topicTitle}`,
  };
}

function scoreIdentity(
  profile: TopicMatchProfile,
  identityBag: ExtractedTokenBag
): { score: number; reason: string | null } {
  const hasCompactMatch =
    (profile.titleCompact.length >= 3 &&
      (identityBag.compacts.has(profile.titleCompact) ||
        identityBag.tokens.has(profile.titleCompact))) ||
    (profile.slugCompact.length >= 3 &&
      (identityBag.compacts.has(profile.slugCompact) ||
        identityBag.tokens.has(profile.slugCompact)));

  if (hasCompactMatch) {
    return {
      score: 0.84,
      reason: `Khớp trực tiếp tên feed / URL với Topic ${profile.entry.title}`,
    };
  }

  if (profile.titleTokens.length > 0) {
    const matched = profile.titleTokens.filter((tok) => identityBag.tokens.has(tok));
    if (matched.length === profile.titleTokens.length) {
      return {
        score: 0.78,
        reason: `Khớp cụm từ khoá "${profile.entry.title}" trên tên nguồn`,
      };
    }
    const longMatched = matched.filter((tok) => tok.length >= 4);
    if (profile.titleTokens.length >= 2 && longMatched.length / profile.titleTokens.length >= 0.5) {
      return {
        score: 0.42,
        reason: `Khớp từ khoá "${longMatched.join(", ")}" với Topic ${profile.entry.title}`,
      };
    }
  }

  return { score: 0, reason: null };
}

function bagMatchesCompact(bag: ExtractedTokenBag, compact: string): boolean {
  return compact.length >= 3 && (bag.compacts.has(compact) || bag.tokens.has(compact));
}

function bagMatchesTopicIdentity(profile: TopicMatchProfile, bag: ExtractedTokenBag): boolean {
  return (
    bagMatchesCompact(bag, profile.titleCompact) ||
    bagMatchesCompact(bag, profile.slugCompact)
  );
}

function countDirectSampleHits(profile: TopicMatchProfile, sampleTitles: string[]): number {
  let hits = 0;
  for (const itemTitle of sampleTitles) {
    const bag = extractTokensFromText(itemTitle, FEED_NOISE_TOKENS);
    const hitsCompact = bagMatchesCompact(bag, profile.titleCompact);
    const hitsAllTokens =
      profile.titleTokens.length > 0 &&
      profile.titleTokens.every((tok) => bag.tokens.has(tok));
    if (hitsCompact || hitsAllTokens) hits++;
  }
  return hits;
}

function collectMatchedVocab(profile: TopicMatchProfile, contentBag: ExtractedTokenBag): string[] {
  const matched: string[] = [];
  for (const tok of profile.vocabTokens) {
    if (tok.length >= 3 && (contentBag.tokens.has(tok) || contentBag.compacts.has(tok))) {
      matched.push(tok);
    }
  }
  return matched;
}

function scoreContentSamples(
  profile: TopicMatchProfile,
  sampleTitles: string[],
  sampleTags: string[]
): { score: number; reason: string | null } {
  if (sampleTitles.length === 0 && sampleTags.length === 0) {
    return { score: 0, reason: null };
  }

  const directItemHits = countDirectSampleHits(profile, sampleTitles);
  const tagBag = extractTokensFromText(sampleTags.join(" "), FEED_NOISE_TOKENS);
  const tagHitsTitle = bagMatchesTopicIdentity(profile, tagBag);
  const contentBag = mergeBags([
    tagBag,
    ...sampleTitles.map((title) => extractTokensFromText(title, GENERIC_VOCAB_STOPWORDS)),
  ]);
  const matchedVocab = collectMatchedVocab(profile, contentBag);

  const ratioBoost =
    sampleTitles.length > 0 ? (directItemHits / sampleTitles.length) * 0.45 : 0;
  const tagBoost = tagHitsTitle ? 0.25 : 0;
  const vocabBoost = Math.min(0.36, matchedVocab.length * 0.09);
  const score = Math.min(0.55, ratioBoost + tagBoost + vocabBoost);

  if (score < MIN_SUGGESTION_SCORE) return { score, reason: null };
  if (directItemHits > 0 || tagHitsTitle) {
    return {
      score,
      reason: `Các tin mẫu nhắc trực tiếp tới ${profile.entry.title}`,
    };
  }
  return {
    score,
    reason: `Nội dung bài mẫu khớp chủ đề ${matchedVocab.slice(0, 3).join(", ")}`,
  };
}

export function isKnownAggregatorFeed(
  host: string | null | undefined,
  allowExternalLinks?: boolean,
  warnings?: string[]
): boolean {
  if (allowExternalLinks) return true;
  const cleanHost = (host ?? "").trim().toLowerCase().replace(/^www\./, "");
  if (cleanHost && KNOWN_AGGREGATOR_HOSTS.has(cleanHost)) return true;
  return Boolean(warnings?.some((w) => /aggregator|domain khác/i.test(w)));
}

export function rankTopicsForFeed(
  signal: FeedTopicSignal,
  catalog: TopicCatalogEntry[]
): RankedTopicSuggestions {
  if (catalog.length === 0) {
    return { suggestedTopics: [], recommendedTopicSlug: null };
  }

  const { bag: urlBag, normalizedHost } = extractUrlIdentity(signal.feedUrl, signal.domain);
  const titleBag = extractTokensFromText(signal.feedTitle, FEED_NOISE_TOKENS);
  const folderBag = extractTokensFromText(signal.folderName, FEED_NOISE_TOKENS);
  const identityBag = mergeBags([urlBag, titleBag, folderBag]);

  const sampleTitles = (signal.sampleTitles ?? []).slice(0, 15);
  const sampleTags = (signal.sampleTags ?? []).slice(0, 30);
  const aggregator =
    Boolean(signal.isAggregator) || isKnownAggregatorFeed(normalizedHost, false);

  const scored: Array<{
    slug: string;
    title: string;
    score: number;
    confidence: TopicSuggestionConfidence;
    reason: string;
  }> = [];

  for (const entry of catalog) {
    const profile = buildTopicProfile(entry);
    const prov = scoreProvenance(entry.slug, entry.title, signal.provenanceCountsBySlug);
    const idMatch = scoreIdentity(profile, identityBag);
    const content = scoreContentSamples(profile, sampleTitles, sampleTags);

    const primary = Math.max(idMatch.score, prov.score);
    const agreementBonus = idMatch.score >= 0.4 && prov.score >= 0.4 ? 0.14 : 0;
    const contentWeight = primary >= 0.75 ? 0.25 : 0.85;
    const totalScore = Math.min(1, primary + agreementBonus + content.score * contentWeight);

    if (totalScore < MIN_SUGGESTION_SCORE) continue;

    const reason =
      (prov.score >= idMatch.score ? prov.reason : idMatch.reason) ??
      idMatch.reason ??
      prov.reason ??
      content.reason ??
      `Khớp chủ đề với Topic ${entry.title}`;
    const confidence: TopicSuggestionConfidence =
      totalScore >= HIGH_CONFIDENCE_FLOOR ? "high" : "medium";

    scored.push({
      slug: entry.slug,
      title: entry.title,
      score: totalScore,
      confidence,
      reason,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, MAX_SUGGESTIONS);

  const first = top[0];
  const second = top[1];
  const hasClearLead = !second || first.score - second.score >= AUTO_RECOMMEND_MARGIN;
  const recommendedTopicSlug =
    !aggregator && first && first.confidence === "high" && hasClearLead ? first.slug : null;

  return {
    suggestedTopics: top.map(({ slug, title, confidence, reason }) => ({
      slug,
      title,
      confidence,
      reason,
    })),
    recommendedTopicSlug,
  };
}
