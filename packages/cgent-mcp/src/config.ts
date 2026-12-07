export interface CgentMcpConfig {
  baseUrl: string;
  adminApiKey: string;
  timeoutMs: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 60_000;

function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === "/") {
    end -= 1;
  }
  return url.slice(0, end);
}

export function resolveCgentConfig(
  env: Record<string, string | undefined> = process.env
): CgentMcpConfig {
  const rawUrl = (env.CGENT_BASE_URL ?? "").trim();
  const adminApiKey = (
    env.CGENT_ADMIN_API_KEY ??
    env.ADMIN_API_KEY ??
    ""
  ).trim();

  if (!rawUrl) {
    throw new Error(
      "Thiếu biến môi trường CGENT_BASE_URL (ví dụ https://cgent.example.com hoặc http://localhost:3334)."
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error("CGENT_BASE_URL không phải URL hợp lệ.");
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error("CGENT_BASE_URL chỉ chấp nhận giao thức http hoặc https.");
  }

  if (!adminApiKey) {
    throw new Error(
      "Thiếu biến môi trường CGENT_ADMIN_API_KEY (hoặc ADMIN_API_KEY) để xác thực quyền Owner với CGent Gateway."
    );
  }

  const rawTimeout = Number(env.CGENT_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.trunc(rawTimeout)))
    : DEFAULT_TIMEOUT_MS;

  return {
    baseUrl: trimTrailingSlashes(parsedUrl.toString()),
    adminApiKey,
    timeoutMs,
  };
}
