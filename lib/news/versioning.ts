import { type HostLookupFn, assertPublicHostname } from "./url-guard";

export type GithubFeedKind = "releases" | "tags" | "commits";

export interface GithubRepoFeedInfo {
  owner: string;
  repo: string;
  kind: GithubFeedKind;
}

export interface VersionedFeedEntry {
  url: string;
  title?: string;
  publishedAt?: string;
}

const GITHUB_API_TIMEOUT_MS = 6_000;
const GITHUB_API_MAX_PAGES = 3;
const GITHUB_API_PER_PAGE = 100;

const PRERELEASE_SUFFIX_REGEX =
  /(?:^|[\s@/v])v?\d+\.\d+(?:\.\d+)?[-.](?:canary|alpha|beta|rc|preview|nightly|next|dev|pre|insiders|experimental|snapshot)\b/i;

const PRERELEASE_KEYWORD_WITH_VERSION_REGEX =
  /\b(?:v?\d+\.\d+(?:\.\d+)?)\b.*\b(?:canary|nightly|pre-?release|release\s+candidate)\b/i;

export function parseGithubRepoFeedUrl(rawUrl: string): GithubRepoFeedInfo | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (host !== "github.com") return null;

  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length < 3) return null;

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, "");
  const tail = segments.slice(2).join("/").toLowerCase();

  if (tail === "releases.atom") {
    return { owner, repo, kind: "releases" };
  }
  if (tail === "tags.atom") {
    return { owner, repo, kind: "tags" };
  }
  if (tail === "commits.atom" || (tail.startsWith("commits/") && tail.endsWith(".atom"))) {
    return { owner, repo, kind: "commits" };
  }
  return null;
}

export function isGithubVersionFeedUrl(rawUrl: string): boolean {
  const info = parseGithubRepoFeedUrl(rawUrl);
  return info !== null && (info.kind === "releases" || info.kind === "tags");
}

export function isGithubCommitsFeedUrl(rawUrl: string): boolean {
  const info = parseGithubRepoFeedUrl(rawUrl);
  return info !== null && info.kind === "commits";
}

export function isPrereleaseVersionLabel(label: string): boolean {
  const trimmed = label.trim();
  if (!trimmed) return false;
  return (
    PRERELEASE_SUFFIX_REGEX.test(trimmed) ||
    PRERELEASE_KEYWORD_WITH_VERSION_REGEX.test(trimmed)
  );
}

function extractTagFromGithubReleaseUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const match = parsed.pathname.match(/\/releases\/tag\/([^/?#]+)/i);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

export function isPrereleaseFeedEntry(entry: VersionedFeedEntry): boolean {
  const tag = extractTagFromGithubReleaseUrl(entry.url);
  if (tag && isPrereleaseVersionLabel(tag)) {
    return true;
  }
  if (entry.title && isPrereleaseVersionLabel(entry.title)) {
    return true;
  }
  return false;
}

export function filterStableVersionEntries<T extends VersionedFeedEntry>(
  entries: T[]
): { entries: T[]; filteredPrereleaseCount: number } {
  const stable: T[] = [];
  let filteredPrereleaseCount = 0;

  for (const entry of entries) {
    if (isPrereleaseFeedEntry(entry)) {
      filteredPrereleaseCount++;
      continue;
    }
    stable.push(entry);
  }

  return { entries: stable, filteredPrereleaseCount };
}

interface GithubReleaseApiItem {
  tag_name?: unknown;
  name?: unknown;
  html_url?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  created_at?: unknown;
}

function readReleaseDateString(raw: GithubReleaseApiItem): string {
  if (typeof raw.published_at === "string" && raw.published_at.trim()) {
    return raw.published_at.trim();
  }
  if (typeof raw.created_at === "string") {
    return raw.created_at.trim();
  }
  return "";
}

function mapGithubApiReleaseToEntry(
  owner: string,
  repo: string,
  raw: GithubReleaseApiItem
): VersionedFeedEntry | null {
  if (raw.draft === true || raw.prerelease === true) return null;
  const tagName = typeof raw.tag_name === "string" ? raw.tag_name.trim() : "";
  if (!tagName || isPrereleaseVersionLabel(tagName)) return null;

  const releaseName = typeof raw.name === "string" ? raw.name.trim() : "";
  if (releaseName && isPrereleaseVersionLabel(releaseName)) return null;

  const htmlUrl =
    typeof raw.html_url === "string" && /^https?:\/\//i.test(raw.html_url.trim())
      ? raw.html_url.trim()
      : `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(tagName)}`;

  const rawDate = readReleaseDateString(raw);
  const parsedMs = rawDate ? Date.parse(rawDate) : Number.NaN;

  return {
    url: htmlUrl,
    title: (releaseName || tagName).slice(0, 240),
    publishedAt: Number.isNaN(parsedMs) ? undefined : new Date(parsedMs).toISOString(),
  };
}

function buildGithubApiHeaders(): Record<string, string> {
  const token = process.env.GITHUB_TOKEN?.trim();
  return {
    Accept: "application/vnd.github+json",
    "User-Agent": "Mozilla/5.0 (compatible; CrisneNewsBot/1.0; +https://crisne.blog)",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function fetchGithubReleasesPage(
  owner: string,
  repo: string,
  page: number,
  options: { headers: Record<string, string>; fetchFn: typeof fetch; signal?: AbortSignal }
): Promise<unknown[] | null> {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=${GITHUB_API_PER_PAGE}&page=${page}`;
  const reqSignal = options.signal
    ? AbortSignal.any([AbortSignal.timeout(GITHUB_API_TIMEOUT_MS), options.signal])
    : AbortSignal.timeout(GITHUB_API_TIMEOUT_MS);

  try {
    const response = await options.fetchFn(url, {
      method: "GET",
      headers: options.headers,
      signal: reqSignal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const payload: unknown = await response.json();
    return Array.isArray(payload) ? payload : null;
  } catch {
    return null;
  }
}

function collectStableEntriesFromPage(
  owner: string,
  repo: string,
  payload: unknown[],
  seenUrls: Set<string>,
  collected: VersionedFeedEntry[],
  maxItems: number
): boolean {
  for (const rawItem of payload) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const entry = mapGithubApiReleaseToEntry(owner, repo, rawItem as GithubReleaseApiItem);
    if (!entry || seenUrls.has(entry.url)) continue;
    seenUrls.add(entry.url);
    collected.push(entry);
    if (collected.length >= maxItems) return true;
  }
  return false;
}

/**
 * Fallback for high-canary GitHub repos (e.g. vercel/next.js) where all 10 entries in
 * `releases.atom` are prereleases/canaries. Queries GitHub's Releases REST API and returns
 * only stable releases, newest first. Fails open to `[]` on network or rate-limit errors.
 */
export async function fetchStableGithubReleasesFallback(
  owner: string,
  repo: string,
  options: {
    maxItems?: number;
    lookupFn?: HostLookupFn;
    fetchFn?: typeof fetch;
    signal?: AbortSignal;
  } = {}
): Promise<VersionedFeedEntry[]> {
  const fetchFn = options.fetchFn ?? fetch;
  const maxItems = Math.min(Math.max(1, options.maxItems ?? 10), 30);

  try {
    await assertPublicHostname("api.github.com", options.lookupFn);
  } catch {
    return [];
  }

  const headers = buildGithubApiHeaders();
  const collected: VersionedFeedEntry[] = [];
  const seenUrls = new Set<string>();

  for (let page = 1; page <= GITHUB_API_MAX_PAGES; page++) {
    const payload = await fetchGithubReleasesPage(owner, repo, page, {
      headers,
      fetchFn,
      signal: options.signal,
    });
    if (!payload || payload.length === 0) break;

    const reachedLimit = collectStableEntriesFromPage(
      owner,
      repo,
      payload,
      seenUrls,
      collected,
      maxItems
    );
    if (reachedLimit || payload.length < GITHUB_API_PER_PAGE) break;
  }

  return collected;
}
