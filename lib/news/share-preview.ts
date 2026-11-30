export type SharePlatformKind = "tiktok" | "youtube" | "facebook" | "instagram" | "web";

export interface SharePreviewMeta {
  platform: SharePlatformKind;
  platformName: string;
  label: string;
  host: string;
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

function stripHttpTokens(raw: string): string {
  return raw
    .split(/\s+/)
    .filter((token) => token.length > 0 && !/^https?:\/\//i.test(token))
    .join(" ")
    .trim();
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
  if (platform !== "tiktok" && platform !== "youtube") return null;
  const firstSegment = pathname.split("/").find(Boolean);
  if (firstSegment && firstSegment.startsWith("@") && firstSegment.length > 1) {
    return firstSegment;
  }
  return null;
}

/** Derives synchronous platform, handle, and caption preview for the share target sheet. */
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
  const isPhoto = platform === "tiktok" && parsed.pathname.toLowerCase().includes("/photo/");
  let label = matched?.label ?? "Bài viết";
  if (isPhoto) {
    label = "Bài ảnh TikTok";
  }
  const isVideo = Boolean(matched?.isVideo) && !isPhoto;
  const handle = extractHandle(parsed.pathname, platform);
  const caption = extractShareCaption(title, text, host);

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
    label,
    host,
    handle,
    caption,
    contextLabel,
    stepOneLabel,
    isVideo,
    isPhoto,
  };
}
