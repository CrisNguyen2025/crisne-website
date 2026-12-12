import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFeedUrl } from "./feed-discovery";
import { parseTikTokProfileUrl } from "./platform-feeds";
import {
  type CreateNewsSourceRequest,
  type NewsSourceDto,
  type NewsSourceType,
  type UpdateNewsSourceRequest,
  NEWS_SOURCE_DEFAULT_FETCH_HOUR,
  isDiscoverySourceType,
  serializeNewsSource,
} from "./schemas";
import { type HostLookupFn, UrlGuardError, assertPublicHostname } from "./url-guard";

export class NewsSourceConflictError extends Error {
  readonly status = 409;

  constructor(message = "Feed URL này đã tồn tại trong danh sách nguồn.") {
    super(message);
    this.name = "NewsSourceConflictError";
  }
}

function cleanDomainInput(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      return new URL(trimmed).hostname.replace(/^www\./, "").replace(/\.$/, "");
    } catch {
      return "";
    }
  }
  return trimmed.split("/")[0].replace(/^www\./, "").replace(/\.$/, "");
}

export function extractSourceDomain(feedUrl: string, overrideDomain?: string): string {
  if (overrideDomain && overrideDomain.trim()) {
    const cleanedOverride = cleanDomainInput(overrideDomain);
    if (!cleanedOverride || !cleanedOverride.includes(".")) {
      throw new UrlGuardError("INVALID_URL", 400, "Domain nguồn không hợp lệ.");
    }
    return cleanedOverride;
  }

  let parsed: URL;
  try {
    parsed = new URL(feedUrl.trim());
  } catch {
    throw new UrlGuardError("INVALID_URL", 400, "Feed URL không hợp lệ.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UrlGuardError("UNSUPPORTED_PROTOCOL", 400, "Feed URL phải dùng http hoặc https.");
  }

  return parsed.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
}

const WITH_ITEM_COUNT = { _count: { select: { items: true } } } as const;

export async function listNewsSources(): Promise<NewsSourceDto[]> {
  const rows = await prisma.newsSource.findMany({
    orderBy: { createdAt: "asc" },
    include: WITH_ITEM_COUNT,
  });
  return rows.map(serializeNewsSource);
}

function parseAndValidateFeedUrl(rawFeedUrl: string): { feedUrl: string; hostname: string } {
  const feedUrl = rawFeedUrl.trim();
  let parsedFeed: URL;
  try {
    parsedFeed = new URL(feedUrl);
  } catch {
    throw new UrlGuardError("INVALID_URL", 400, "Feed URL không hợp lệ.");
  }
  if (parsedFeed.protocol !== "http:" && parsedFeed.protocol !== "https:") {
    throw new UrlGuardError("UNSUPPORTED_PROTOCOL", 400, "Feed URL phải dùng http hoặc https.");
  }
  if (parsedFeed.username || parsedFeed.password) {
    throw new UrlGuardError("INVALID_URL", 400, "Feed URL không được chứa thông tin đăng nhập.");
  }
  return { feedUrl, hostname: parsedFeed.hostname };
}

function resolveCreatedSourceDomain(
  feedUrl: string,
  explicitDomain: string | undefined,
  resolved: { discovered: boolean; siteHost?: string }
): string {
  if (explicitDomain?.trim()) return extractSourceDomain(feedUrl, explicitDomain);
  if (resolved.discovered && resolved.siteHost) return resolved.siteHost;
  return extractSourceDomain(feedUrl);
}

function resolveInitialCrawlSince(
  sourceType: NewsSourceType,
  inputCrawlSince: string | null | undefined
): string | null | undefined {
  if (inputCrawlSince !== undefined) return inputCrawlSince;
  if (sourceType === "tiktok_profile") return new Date().toISOString();
  return undefined;
}

function parseConfigObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { ...(parsed as Record<string, unknown>) };
    }
  } catch {
    // Malformed config JSON falls back to an empty object
  }
  return {};
}

function applySummaryModeConfig(
  base: Record<string, unknown>,
  lazySummarize: boolean | undefined,
  autoDeepSummarize: boolean | undefined
): void {
  // autoDeepSummarize and lazySummarize are mutually exclusive
  if (autoDeepSummarize === true) {
    base.autoDeepSummarize = true;
    base.lazySummarize = false;
    return;
  }
  if (lazySummarize === true) {
    base.lazySummarize = true;
    base.autoDeepSummarize = false;
    return;
  }
  if (lazySummarize !== undefined) base.lazySummarize = lazySummarize;
  if (autoDeepSummarize !== undefined) base.autoDeepSummarize = autoDeepSummarize;
}

function applyCrawlSinceConfig(
  base: Record<string, unknown>,
  crawlSince: string | null | undefined
): void {
  if (crawlSince === null) {
    delete base.crawlSince;
    return;
  }
  if (typeof crawlSince !== "string" || !crawlSince.trim()) return;
  const ms = Date.parse(crawlSince.trim());
  if (!Number.isNaN(ms)) {
    base.crawlSince = new Date(ms).toISOString();
  }
}

async function resolveDiscoveryOrFeedInput(
  rawFeedUrl: string,
  hostname: string,
  explicitSourceType: NewsSourceType | undefined,
  options: { lookupFn?: HostLookupFn; fetchFn?: typeof fetch }
) {
  if (!isDiscoverySourceType(explicitSourceType)) {
    return resolveFeedUrl(rawFeedUrl, options);
  }
  if (explicitSourceType === "tiktok_profile") {
    const normalizedTikTok = parseTikTokProfileUrl(rawFeedUrl);
    if (normalizedTikTok) {
      return {
        feedUrl: normalizedTikTok.profileUrl,
        discovered: false,
        siteHost: "tiktok.com",
        sourceType: explicitSourceType,
      };
    }
  }
  return {
    feedUrl: rawFeedUrl,
    discovered: false,
    siteHost: hostname,
    sourceType: explicitSourceType,
  };
}

export async function createNewsSource(
  input: CreateNewsSourceRequest,
  options: { lookupFn?: HostLookupFn; fetchFn?: typeof fetch } = {}
): Promise<NewsSourceDto> {
  const { feedUrl: rawFeedUrl, hostname } = parseAndValidateFeedUrl(input.feedUrl);
  await assertPublicHostname(hostname, options.lookupFn);

  const resolved = await resolveDiscoveryOrFeedInput(
    rawFeedUrl,
    hostname,
    input.sourceType,
    options
  );
  const feedUrl = resolved.feedUrl;
  const domain = resolveCreatedSourceDomain(feedUrl, input.domain, resolved);
  await assertPublicHostname(domain, options.lookupFn);
  const sourceType: NewsSourceType =
    input.sourceType ??
    resolved.sourceType ??
    (parseTikTokProfileUrl(feedUrl) ? "tiktok_profile" : "rss");
  const configJson =
    mergeSourceConfigJson("{}", {
      maxItemsPerScan: input.maxItemsPerScan,
      lazySummarize: input.lazySummarize,
      autoDeepSummarize: input.autoDeepSummarize,
      crawlSince: resolveInitialCrawlSince(sourceType, input.crawlSince),
    }) ?? "{}";

  try {
    const created = await prisma.newsSource.create({
      data: {
        name: input.name.trim(),
        feedUrl,
        domain,
        sourceType,
        configJson,
        enabled: input.enabled ?? true,
        ...(input.fetchIntervalDays !== undefined
          ? { fetchIntervalDays: input.fetchIntervalDays }
          : {}),
        // Set explicitly: databases migrated earlier still carry the old column default (11)
        fetchHour: input.fetchHour ?? NEWS_SOURCE_DEFAULT_FETCH_HOUR,
        ...(input.allowExternalLinks !== undefined
          ? { allowExternalLinks: input.allowExternalLinks }
          : {}),
        ...(input.defaultTopicSlug !== undefined
          ? { defaultTopicSlug: input.defaultTopicSlug?.trim() || null }
          : {}),
      },
    });
    return serializeNewsSource(created);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new NewsSourceConflictError();
    }
    throw error;
  }
}

function resolveUpdatedSourceType(
  input: UpdateNewsSourceRequest,
  resolvedSourceType: NewsSourceType | undefined,
  nextFeedUrl: string
): NewsSourceType | undefined {
  if (input.sourceType) return input.sourceType;
  if (!input.feedUrl) return undefined;
  if (resolvedSourceType) return resolvedSourceType;
  return parseTikTokProfileUrl(nextFeedUrl) ? "tiktok_profile" : "rss";
}
interface SourceConfigPatch {
  maxItemsPerScan?: number;
  lazySummarize?: boolean;
  autoDeepSummarize?: boolean;
  crawlSince?: string | null;
}

function mergeSourceConfigJson(
  existingRaw: string,
  patch: SourceConfigPatch
): string | undefined {
  const { maxItemsPerScan, lazySummarize, autoDeepSummarize, crawlSince } = patch;
  const hasAnyChange =
    maxItemsPerScan !== undefined ||
    lazySummarize !== undefined ||
    autoDeepSummarize !== undefined ||
    crawlSince !== undefined;
  if (!hasAnyChange) return undefined;

  const base = parseConfigObject(existingRaw);
  if (maxItemsPerScan !== undefined) base.maxItemsPerScan = maxItemsPerScan;
  applySummaryModeConfig(base, lazySummarize, autoDeepSummarize);
  applyCrawlSinceConfig(base, crawlSince);
  return Object.keys(base).length > 0 ? JSON.stringify(base) : "{}";
}

function buildSourceUpdateData(
  input: UpdateNewsSourceRequest,
  nextFeedUrl: string,
  feedUrlChanged: boolean,
  nextDomain: string,
  nextSourceType?: NewsSourceType,
  nextConfigJson?: string
): Prisma.NewsSourceUpdateInput {
  return {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.feedUrl !== undefined ? { feedUrl: nextFeedUrl } : {}),
    ...(nextSourceType !== undefined ? { sourceType: nextSourceType } : {}),
    ...(nextConfigJson !== undefined ? { configJson: nextConfigJson } : {}),
    ...(feedUrlChanged
      ? { etag: null, lastModified: null, lastError: null, consecutiveFailures: 0, nextFetchAt: null }
      : {}),
    ...(input.domain !== undefined || input.feedUrl !== undefined ? { domain: nextDomain } : {}),
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.fetchIntervalDays !== undefined ? { fetchIntervalDays: input.fetchIntervalDays } : {}),
    ...(input.fetchHour !== undefined ? { fetchHour: input.fetchHour } : {}),
    ...(input.allowExternalLinks !== undefined ? { allowExternalLinks: input.allowExternalLinks } : {}),
    ...(input.defaultTopicSlug !== undefined
      ? { defaultTopicSlug: input.defaultTopicSlug?.trim() || null }
      : {}),
  };
}

export async function updateNewsSource(
  id: string,
  input: UpdateNewsSourceRequest,
  options: { lookupFn?: HostLookupFn; fetchFn?: typeof fetch } = {}
): Promise<NewsSourceDto | null> {
  const existing = await prisma.newsSource.findUnique({ where: { id } });
  if (!existing) return null;

  let nextFeedUrl = existing.feedUrl;
  let feedDiscovered = false;
  let resolvedSiteHost: string | undefined;
  let resolvedSourceType: NewsSourceType | undefined;
  if (input.feedUrl) {
    const validatedFeed = parseAndValidateFeedUrl(input.feedUrl);
    await assertPublicHostname(validatedFeed.hostname, options.lookupFn);
    const resolved = isDiscoverySourceType(input.sourceType ?? existing.sourceType)
      ? {
          feedUrl: validatedFeed.feedUrl,
          discovered: false,
          siteHost: validatedFeed.hostname,
          sourceType: (input.sourceType ?? existing.sourceType) as NewsSourceType,
        }
      : await resolveFeedUrl(validatedFeed.feedUrl, options);
    nextFeedUrl = resolved.feedUrl;
    feedDiscovered = resolved.discovered;
    resolvedSiteHost = resolved.siteHost;
    resolvedSourceType = resolved.sourceType;
  }

  let nextDomain = existing.domain;
  if (input.domain !== undefined || input.feedUrl) {
    nextDomain = resolveCreatedSourceDomain(nextFeedUrl, input.domain, {
      discovered: feedDiscovered,
      siteHost: resolvedSiteHost,
    });
    await assertPublicHostname(nextDomain, options.lookupFn);
  }

  const nextSourceType = resolveUpdatedSourceType(input, resolvedSourceType, nextFeedUrl);
  const nextConfigJson = mergeSourceConfigJson(existing.configJson, {
    maxItemsPerScan: input.maxItemsPerScan,
    lazySummarize: input.lazySummarize,
    autoDeepSummarize: input.autoDeepSummarize,
    crawlSince: input.crawlSince,
  });
  const feedUrlChanged = input.feedUrl !== undefined && nextFeedUrl !== existing.feedUrl;
  const data = buildSourceUpdateData(
    input,
    nextFeedUrl,
    feedUrlChanged,
    nextDomain,
    nextSourceType,
    nextConfigJson
  );

  try {
    const updated = await prisma.newsSource.update({
      where: { id },
      data,
      include: WITH_ITEM_COUNT,
    });
    return serializeNewsSource(updated);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new NewsSourceConflictError();
    }
    throw error;
  }
}

export async function deleteNewsSource(id: string): Promise<boolean> {
  const existing = await prisma.newsSource.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) return false;

  await prisma.newsSource.delete({ where: { id } });
  return true;
}
