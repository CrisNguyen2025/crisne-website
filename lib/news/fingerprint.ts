const RELEASE_STOPWORDS = new Set([
  "release",
  "released",
  "releases",
  "version",
  "update",
  "updated",
  "announcing",
  "introducing",
  "whats",
  "what",
  "new",
  "in",
  "the",
  "for",
  "with",
  "from",
  "and",
  "how",
  "to",
  "is",
  "are",
  "out",
  "now",
  "ra",
  "mat",
  "phien",
  "ban",
  "cap",
  "nhat",
  "tin",
  "moi",
  "review",
  "danh",
  "gia",
  "huong",
  "dan",
  "tong",
  "hop",
  "chi",
  "tiet",
  "cua",
  "va",
  "cho",
  "tu",
  "ve",
  "co",
  "gi",
  "vua",
  "la",
  "tai",
  "sao",
  "nhung",
  "diem",
  "noi",
  "bat",
]);

const SEMVER_IN_TEXT_RE =
  /(?:^|[\s/@_-])v?(\d{1,3}\.\d{1,3}(?:\.\d{1,3})?)(?=$|[\s,;:)!?/@_-])/i;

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

function safeDecodeComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeGitHubReleaseTag(rawTag: string): string {
  return safeDecodeComponent(rawTag)
    .toLowerCase()
    .trim()
    .replace(/^v(?=\d)/, "");
}

function extractGitHubEntityKey(parts: string[]): string | null {
  if (parts.length < 2) return null;
  const owner = parts[0].toLowerCase();
  const repo = parts[1].replace(/\.git$/i, "").toLowerCase();
  if (!owner || !repo) return null;

  const isIssueOrPr =
    (parts[2] === "issues" || parts[2] === "pull") &&
    Boolean(parts[3]) &&
    /^\d+$/.test(parts[3]);
  if (isIssueOrPr) {
    return `github:${owner}/${repo}#${parts[3]}`;
  }

  if (parts[2] === "releases" && parts[3] === "tag" && parts[4]) {
    const normalizedTag = normalizeGitHubReleaseTag(parts[4]);
    if (normalizedTag) {
      return `github:${owner}/${repo}@${normalizedTag}`;
    }
  }

  return parts.length === 2 ? `github:${owner}/${repo}` : null;
}

function extractYouTubeEntityKey(
  host: string,
  parts: string[],
  searchParams: URLSearchParams
): string | null {
  if (host === "youtu.be") {
    return parts[0] ? `youtube:${parts[0]}` : null;
  }
  if (host !== "youtube.com" && host !== "m.youtube.com") return null;
  const videoParam = searchParams.get("v");
  if (videoParam) return `youtube:${videoParam}`;
  if (
    parts.length >= 2 &&
    (parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed")
  ) {
    return `youtube:${parts[1]}`;
  }
  return null;
}

function extractSocialEntityKey(host: string, parts: string[]): string | null {
  const isTikTok = host === "tiktok.com" || host === "m.tiktok.com";
  if (
    isTikTok &&
    parts[0]?.startsWith("@") &&
    (parts[1] === "video" || parts[1] === "photo") &&
    /^\d+$/.test(parts[2] ?? "")
  ) {
    return `tiktok:${parts[2]}`;
  }

  const isX = host === "x.com" || host === "twitter.com";
  if (isX && parts[1] === "status" && /^\d+$/.test(parts[2] ?? "")) {
    return `x:${parts[2]}`;
  }
  return null;
}

function extractHuggingFaceEntityKey(parts: string[]): string | null {
  if (parts.length < 2) return null;
  const kind = parts[0].toLowerCase();
  const isTyped = kind === "datasets" || kind === "spaces" || kind === "papers";
  if (isTyped) {
    return parts[2]
      ? `hf:${kind}:${parts[1].toLowerCase()}/${parts[2].toLowerCase()}`
      : null;
  }
  return `hf:${parts[0].toLowerCase()}/${parts[1].toLowerCase()}`;
}

function extractGoOrRustEntityKey(host: string, parts: string[]): string | null {
  if (host === "crates.io" && parts[0] === "crates" && parts[1]) {
    return `crates:${parts[1].toLowerCase()}`;
  }
  if (host === "pkg.go.dev" && parts.length >= 1) {
    const cleanParts = [...parts];
    const lastSegment = cleanParts[cleanParts.length - 1];
    const atIndex = lastSegment.indexOf("@");
    if (atIndex >= 0) {
      cleanParts[cleanParts.length - 1] = lastSegment.slice(0, atIndex);
    }
    const joined = cleanParts.filter(Boolean).join("/").toLowerCase();
    return joined ? `gopkg:${joined}` : null;
  }
  return null;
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
  return extractGoOrRustEntityKey(host, parts);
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
    extractSocialEntityKey(host, parts) ??
    extractPackageOrPaperEntityKey(host, parts)
  );
}

function normalizeSemVerToken(rawVersion: string): string | null {
  const segs = rawVersion.split(".");
  if (segs.length < 2 || segs.length > 3) return null;
  const major = Number.parseInt(segs[0], 10);
  if (Number.isNaN(major) || major >= 1900) return null;
  if (segs.length === 3 && segs[2] === "0") {
    return `${segs[0]}.${segs[1]}`;
  }
  return rawVersion;
}

function parseReleaseUrlHint(rawUrl: string | null | undefined): {
  repoEntity: string | null;
  tagVersion: string | null;
} {
  if (!rawUrl) return { repoEntity: null, tagVersion: null };
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "github.com") return { repoEntity: null, tagVersion: null };
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return { repoEntity: null, tagVersion: null };
    const rawRepo = parts[1].replace(/\.git$/i, "").toLowerCase();
    const cleanedRepo = rawRepo.replace(/\.js$/i, "js").replace(/[^a-z0-9]+/g, "");
    const repoEntity =
      cleanedRepo.length >= 2 && /[a-z]/.test(cleanedRepo) ? cleanedRepo : null;
    const tagMatch =
      parts[2] === "releases" && parts[3] === "tag" && parts[4]
        ? SEMVER_IN_TEXT_RE.exec(safeDecodeComponent(parts[4]))
        : null;
    const tagVersion = tagMatch ? normalizeSemVerToken(tagMatch[1]) : null;
    return { repoEntity, tagVersion };
  } catch {
    return { repoEntity: null, tagVersion: null };
  }
}

function tokenizeEntityCandidates(segment: string): string[] {
  const folded = segment
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b([a-z0-9]+)\.js\b/g, "$1js")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!folded) return [];

  const rawTokens = folded.split(/\s+/).filter(Boolean);
  const merged: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const current = rawTokens[i];
    if (rawTokens[i + 1] === "js" && /^[a-z0-9]+$/.test(current) && current.length >= 2) {
      merged.push(`${current}js`);
      i += 1;
      continue;
    }
    merged.push(current);
  }
  return merged.filter(
    (tok) => tok.length >= 2 && /[a-z]/.test(tok) && !RELEASE_STOPWORDS.has(tok)
  );
}

/**
 * Computes a deterministic 0-LLM `(techEntity, normalizedSemVer)` event fingerprint
 * so cross-language / cross-platform coverage of the same software release groups together.
 */
export function extractReleaseEventFingerprint(
  title: string,
  url?: string | null
): string | null {
  const urlHint = parseReleaseUrlHint(url);
  const match = SEMVER_IN_TEXT_RE.exec(title);
  const version =
    (match ? normalizeSemVerToken(match[1]) : null) ?? urlHint.tagVersion;
  if (!version) return null;

  if (urlHint.repoEntity) {
    return `${urlHint.repoEntity}@${version}`;
  }

  const beforeText = match ? title.slice(0, match.index) : title;
  const beforeTokens = tokenizeEntityCandidates(beforeText);
  const entity =
    beforeTokens[beforeTokens.length - 1] ?? tokenizeEntityCandidates(title)[0];
  if (!entity) return null;

  return `${entity}@${version}`;
}
