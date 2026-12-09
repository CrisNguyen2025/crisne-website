export type SharePlatformKind = "tiktok" | "youtube" | "facebook" | "instagram" | "web";

export interface SharePreviewMeta {
  platform: SharePlatformKind;
  platformName: string;
  label: string;
  host: string;
  displayUrl: string;
  handle: string | null;
  caption: string | null;
  contextLabel: string;
  stepOneLabel: string;
  isVideo: boolean;
  isPhoto: boolean;
}

const PLATFORM_RULES: {
  hosts: string[];
  platform: SharePlatformKind;
  platformName: string;
  label: string;
  isVideo: boolean;
}[] = [
  {
    hosts: ["tiktok.com"],
    platform: "tiktok",
    platformName: "TikTok",
    label: "Video TikTok",
    isVideo: true,
  },
  {
    hosts: ["youtube.com", "youtu.be"],
    platform: "youtube",
    platformName: "YouTube",
    label: "Video YouTube",
    isVideo: true,
  },
  {
    hosts: ["facebook.com", "fb.watch"],
    platform: "facebook",
    platformName: "Facebook",
    label: "Video Facebook",
    isVideo: true,
  },
  {
    hosts: ["instagram.com"],
    platform: "instagram",
    platformName: "Instagram",
    label: "Bài Instagram",
    isVideo: true,
  },
];

const MAX_CAPTION_LENGTH = 120;
const TRACKING_PARAMS = new Set([
  "si",
  "feature",
  "fbclid",
  "igshid",
  "is_from_webapp",
  "sender_device",
  "_r",
  "_t",
  "share_app_id",
  "ref",
  "ref_src",
  "s",
]);
const FB_RESERVED_SEGMENTS = new Set([
  "watch",
  "share",
  "reel",
  "reels",
  "videos",
  "groups",
  "stories",
  "events",
  "photo",
  "permalink.php",
  "story.php",
]);

const PLATFORM_TITLE_SUFFIXES = ["youtube", "tiktok", "facebook", "instagram"] as const;
const TITLE_SEPARATORS = new Set(["-", "|", "•", "·"]);

function stripTrailingPlatformSuffix(text: string): string {
  const lower = text.toLowerCase();
  const matched = PLATFORM_TITLE_SUFFIXES.find((suffix) => lower.endsWith(suffix));
  if (!matched) return text;
  const before = text.slice(0, text.length - matched.length).trimEnd();
  const sep = before.at(-1);
  if (!sep || !TITLE_SEPARATORS.has(sep)) return text;
  const trimmed = before.slice(0, -1).trimEnd();
  return trimmed || text;
}

function trimTrailingSlashes(pathname: string): string {
  let end = pathname.length;
  while (end > 0 && pathname[end - 1] === "/") {
    end -= 1;
  }
  return pathname.slice(0, end);
}

function stripHttpTokens(raw: string): string {
  const joined = raw
    .split(/\s+/)
    .filter((token) => token.length > 0 && !/^https?:\/\//i.test(token))
    .join(" ")
    .trim();
  return stripTrailingPlatformSuffix(joined);
}

export function formatShareDisplayUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith("utm_")) {
        parsed.searchParams.delete(key);
      }
    }
    const host = parsed.hostname.replace(/^(?:www|m)\./i, "");
    const path = parsed.pathname === "/" ? "" : trimTrailingSlashes(parsed.pathname);
    const search = parsed.search;
    return `${host}${path}${search}`;
  } catch {
    return rawUrl;
  }
}

export function extractShareCaption(
  title: string | undefined,
  text: string | undefined,
  host: string
): string | null {
  const candidates = [title, text];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const cleaned = stripHttpTokens(candidate);
    if (cleaned.length < 3) continue;
    if (cleaned.toLowerCase() === host.toLowerCase()) continue;
    return cleaned.length > MAX_CAPTION_LENGTH
      ? `${cleaned.slice(0, MAX_CAPTION_LENGTH - 1).trimEnd()}…`
      : cleaned;
  }
  return null;
}

function extractHandle(pathname: string, platform: SharePlatformKind): string | null {
  const segments = pathname.split("/").filter(Boolean);
  const firstSegment = segments[0];
  if (!firstSegment) return null;

  if (platform === "tiktok" || platform === "youtube") {
    if (firstSegment.startsWith("@") && firstSegment.length > 1) {
      return firstSegment;
    }
    return null;
  }

  if (
    platform === "facebook" &&
    segments[1]?.toLowerCase() === "videos" &&
    !FB_RESERVED_SEGMENTS.has(firstSegment.toLowerCase())
  ) {
    return firstSegment;
  }

  return null;
}

function resolvePlatformMedia(
  platform: SharePlatformKind,
  pathname: string,
  defaultLabel: string,
  defaultIsVideo: boolean
): { label: string; isVideo: boolean; isPhoto: boolean } {
  const lower = pathname.toLowerCase();
  if (platform === "tiktok" && lower.includes("/photo/")) {
    return { label: "Bài ảnh TikTok", isVideo: false, isPhoto: true };
  }
  if (platform === "youtube") {
    if (lower.startsWith("/shorts/")) {
      return { label: "YouTube Shorts", isVideo: true, isPhoto: false };
    }
    if (lower.startsWith("/live/")) {
      return { label: "YouTube Live", isVideo: true, isPhoto: false };
    }
  }
  if (
    platform === "facebook" &&
    (lower.startsWith("/reel/") || lower.startsWith("/reels/") || lower.startsWith("/share/r/"))
  ) {
    return { label: "Facebook Reel", isVideo: true, isPhoto: false };
  }
  if (platform === "instagram") {
    if (lower.startsWith("/reel/") || lower.startsWith("/reels/")) {
      return { label: "Instagram Reel", isVideo: true, isPhoto: false };
    }
    if (lower.startsWith("/p/")) {
      return { label: "Bài Instagram", isVideo: false, isPhoto: true };
    }
  }
  return { label: defaultLabel, isVideo: defaultIsVideo, isPhoto: false };
}

/** Derives synchronous platform, channel handle, clean URL, and caption preview for the share target sheet. */
export function buildSharePreview(
  url: string,
  title?: string,
  text?: string
): SharePreviewMeta {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      platform: "web",
      platformName: "Web",
      label: "Liên kết",
      host: url,
      displayUrl: url,
      handle: null,
      caption: extractShareCaption(title, text, url),
      contextLabel: "Lưu liên kết",
      stepOneLabel: "Nhận liên kết",
      isVideo: false,
      isPhoto: false,
    };
  }

  const host = parsed.hostname.replace(/^www\./, "");
  const matched = PLATFORM_RULES.find((rule) =>
    rule.hosts.some((candidate) => host === candidate || host.endsWith(`.${candidate}`))
  );

  const platform: SharePlatformKind = matched?.platform ?? "web";
  const platformName = matched?.platformName ?? host;
  const media = resolvePlatformMedia(
    platform,
    parsed.pathname,
    matched?.label ?? "Bài viết",
    Boolean(matched?.isVideo)
  );
  const handle = extractHandle(parsed.pathname, platform);
  const caption = extractShareCaption(title, text, host);
  const displayUrl = formatShareDisplayUrl(url);

  let contextLabel = "Lưu liên kết";
  if (handle) {
    contextLabel = `${platformName} · ${handle}`;
  } else if (matched) {
    contextLabel = `Lưu từ ${platformName}`;
  }

  const stepOneLabel = matched ? `Nhận liên kết ${platformName}` : "Nhận liên kết";

  return {
    platform,
    platformName,
    label: media.label,
    host,
    displayUrl,
    handle,
    caption,
    contextLabel,
    stepOneLabel,
    isVideo: media.isVideo,
    isPhoto: media.isPhoto,
  };
}
