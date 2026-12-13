import type { RepoManifestSummary } from "./schemas";

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_FETCH_TIMEOUT_MS = 8_000;
const MAX_MANIFEST_BYTES = 128_000;

export const ALLOWED_MANIFEST_FILES = [
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
] as const;

export class GithubAuthError extends Error {
  readonly code: "GITHUB_TOKEN_INVALID" | "GITHUB_HTTP_ERROR";

  constructor(code: "GITHUB_TOKEN_INVALID" | "GITHUB_HTTP_ERROR", message: string) {
    super(message);
    this.code = code;
  }
}

function buildGithubHeaders(token: string, rawAccept = false): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: rawAccept ? "application/vnd.github.raw+json" : "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "crisne-techstack-radar/1.0",
  };
}

export async function fetchGithubViewer(token: string): Promise<{ login: string }> {
  const res = await fetch(`${GITHUB_API_BASE}/user`, {
    headers: buildGithubHeaders(token),
    signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 403) {
    throw new GithubAuthError("GITHUB_TOKEN_INVALID", "GitHub Personal Access Token không hợp lệ hoặc thiếu quyền.");
  }
  if (!res.ok) {
    throw new GithubAuthError("GITHUB_HTTP_ERROR", `GitHub API returned HTTP ${res.status}`);
  }
  const body = (await res.json()) as { login?: unknown };
  const login = typeof body.login === "string" ? body.login.trim() : "";
  if (!login) {
    throw new GithubAuthError("GITHUB_HTTP_ERROR", "GitHub profile did not return a login.");
  }
  return { login };
}

export function parsePackageJsonDeps(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as {
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };
    return Array.from(
      new Set([
        ...Object.keys(parsed.dependencies ?? {}),
        ...Object.keys(parsed.devDependencies ?? {}),
      ])
    );
  } catch {
    return [];
  }
}

export function parsePyprojectDeps(raw: string): string[] {
  const found = new Set<string>();
  for (const match of raw.matchAll(/["']([A-Za-z0-9_.-]{2,64})(?:\[[^\]]+\])?\s*(?:[><=~!][^"']*)?["']/g)) {
    const pkg = match[1]?.toLowerCase() ?? "";
    if (pkg && !pkg.includes(".") && pkg !== "python" && pkg !== "hatchling" && pkg !== "setuptools") {
      found.add(pkg);
    }
  }
  return Array.from(found);
}

export function parseCargoTomlDeps(raw: string): string[] {
  return Object.keys(parseCargoTomlDepVersions(raw));
}

function parseCargoDepLine(line: string): [string, string] | null {
  const eqIdx = line.indexOf("=");
  if (eqIdx <= 0) return null;
  const rawName = line.slice(0, eqIdx).trim();
  if (!/^[A-Za-z0-9_-]{2,64}$/.test(rawName)) return null;
  const rhs = line.slice(eqIdx + 1).trim();
  if (rhs.startsWith('"') || rhs.startsWith("'")) {
    const q = rhs[0];
    const endIdx = rhs.indexOf(q, 1);
    return [rawName.toLowerCase(), endIdx > 0 ? rhs.slice(1, endIdx) : ""];
  }
  const verMatch = rhs.match(/version\s*=\s*["']([^"']+)["']/);
  return [rawName.toLowerCase(), verMatch?.[1] ?? ""];
}

export function parseCargoTomlDepVersions(raw: string): Record<string, string> {
  const found: Record<string, string> = {};
  let inDeps = false;
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("[")) {
      inDeps = /^\[(?:dev-)?dependencies\]$/i.test(line);
      continue;
    }
    if (!inDeps || !line || line.startsWith("#")) continue;
    const entry = parseCargoDepLine(line);
    if (entry) found[entry[0]] = entry[1];
  }
  return found;
}

export function parsePackageJsonDepVersions(raw: string): Record<string, string> {
  try {
    const parsed = JSON.parse(raw) as {
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };
    const merged: Record<string, string> = {};
    for (const source of [parsed.dependencies, parsed.devDependencies]) {
      if (!source || typeof source !== "object") continue;
      for (const [dep, ver] of Object.entries(source)) {
        if (typeof ver === "string") merged[dep] = ver;
      }
    }
    return merged;
  } catch {
    return {};
  }
}

export function parsePyprojectDepVersions(raw: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of raw.matchAll(/["']([A-Za-z0-9_.-]{2,64})(?:\[[^\]]+\])?\s*([><=~!][^"']*)?["']/g)) {
    const pkg = match[1]?.toLowerCase() ?? "";
    if (pkg && !pkg.includes(".") && pkg !== "python" && pkg !== "hatchling" && pkg !== "setuptools") {
      found[pkg] = (match[2] ?? "").trim();
    }
  }
  return found;
}

export function parseGoModDepVersions(raw: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const rawLine of raw.split(/\r?\n/)) {
    const cleaned = rawLine.trim().replace(/^require\s+/, "").trim();
    if (!cleaned || cleaned.startsWith("//") || cleaned === "(" || cleaned === ")") continue;
    const parts = cleaned.split(/\s+/);
    const mod = parts[0] ?? "";
    const ver = parts[1] ?? "";
    if (mod.includes("/") && /^v\d+/.test(ver)) {
      found[mod] = ver;
    }
  }
  return found;
}

export function parseManifestDepVersions(filename: string, raw: string): Record<string, string> {
  switch (filename) {
    case "package.json":
      return parsePackageJsonDepVersions(raw);
    case "pyproject.toml":
      return parsePyprojectDepVersions(raw);
    case "Cargo.toml":
      return parseCargoTomlDepVersions(raw);
    case "go.mod":
      return parseGoModDepVersions(raw);
    default:
      return {};
  }
}

export function parseMajorVersionFromSpec(rawSpec: string): number | null {
  const m = rawSpec.match(/\d{1,3}/);
  if (!m) return null;
  const parsed = Number.parseInt(m[0], 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export function extractCanonicalTechVersions(
  depVersions: Readonly<Record<string, string>>
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [dep, spec] of Object.entries(depVersions)) {
    const mapped = CANONICAL_TECH_MAP.find(([re]) => re.test(dep.trim()));
    if (!mapped) continue;
    const major = parseMajorVersionFromSpec(spec);
    if (major === null) continue;
    const techName = mapped[1];
    const current = result[techName];
    if (current === undefined || major > current) {
      result[techName] = major;
    }
  }
  return result;
}

export function parseGoModDeps(raw: string): string[] {
  const found = new Set<string>();
  for (const rawLine of raw.split(/\r?\n/)) {
    const cleaned = rawLine.trim().replace(/^require\s+/, "").trim();
    if (!cleaned || cleaned.startsWith("//") || cleaned === "(" || cleaned === ")") continue;
    const parts = cleaned.split(/\s+/);
    const mod = parts[0] ?? "";
    const ver = parts[1] ?? "";
    if (mod.includes("/") && /^v\d+/.test(ver)) {
      found.add(mod);
    }
  }
  return Array.from(found);
}

const CANONICAL_TECH_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/^next$/i, "Next.js"],
  [/^react$/i, "React"],
  [/^tailwindcss$|^@tailwindcss\//i, "Tailwind CSS"],
  [/^@prisma\/client$|^prisma$/i, "Prisma"],
  [/^@libsql\/client$/i, "Turso / libSQL"],
  [/^zod$/i, "Zod"],
  [/^vitest$/i, "Vitest"],
  [/^@playwright\/test$|^playwright$/i, "Playwright"],
  [/^@tanstack\/react-query$/i, "React Query"],
  [/^langchain|^langgraph$/i, "LangGraph / LangChain"],
  [/^fastapi$/i, "FastAPI"],
  [/^pydantic$/i, "Pydantic"],
  [/^httpx$/i, "HTTPX"],
  [/^tokio$/i, "Tokio"],
  [/^axum$/i, "Axum"],
  [/^framer-motion$/i, "Framer Motion"],
  [/^lexical$|^@lexical\//i, "Lexical"],
  [/^@aws-sdk\/client-s3$/i, "Cloudflare R2 / S3"],
  [/^langfuse$/i, "Langfuse"],
];

export function normalizeDetectedTechStack(rawDeps: string[]): string[] {
  const normalized = new Set<string>();
  for (const dep of rawDeps) {
    const clean = dep.trim();
    if (!clean) continue;
    const mapped = CANONICAL_TECH_MAP.find(([re]) => re.test(clean));
    if (mapped) {
      normalized.add(mapped[1]);
      continue;
    }
    if (!clean.startsWith("@types/") && !clean.startsWith("eslint") && clean.length >= 3) {
      normalized.add(clean);
    }
  }
  return Array.from(normalized).slice(0, 40);
}

async function fetchSingleManifestFile(
  token: string,
  repoFullName: string,
  filename: string
): Promise<string | null> {
  const encodedPath = filename
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  const url = `${GITHUB_API_BASE}/repos/${repoFullName}/contents/${encodedPath}`;
  const res = await fetch(url, {
    headers: buildGithubHeaders(token, true),
    signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) {
    throw new GithubAuthError("GITHUB_TOKEN_INVALID", "GitHub token bị từ chối khi đọc manifest.");
  }
  if (!res.ok) return null;
  const text = await res.text();
  return text.slice(0, MAX_MANIFEST_BYTES);
}

/**
 * Fetches ONLY dependency manifest files (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`)
 * for a single `owner/repo` (ADR-0026: never fetches source code).
 */
export async function fetchGithubRepoManifests(
  token: string,
  repoFullName: string
): Promise<RepoManifestSummary> {
  const results = await Promise.all(
    ALLOWED_MANIFEST_FILES.map(async (filename) => ({
      filename,
      content: await fetchSingleManifestFile(token, repoFullName, filename),
    }))
  );

  const manifestsFound: string[] = [];
  const depSet = new Set<string>();
  const depVersionMap: Record<string, string> = {};
  for (const entry of results) {
    if (!entry.content) continue;
    manifestsFound.push(entry.filename);
    const parsedVersions = parseManifestDepVersions(entry.filename, entry.content);
    for (const [dep, ver] of Object.entries(parsedVersions)) {
      depSet.add(dep);
      if (ver && !depVersionMap[dep]) {
        depVersionMap[dep] = ver;
      }
    }
  }

  return {
    repo: repoFullName,
    manifestsFound,
    dependencies: Array.from(depSet).slice(0, 120),
    ...(Object.keys(depVersionMap).length > 0 ? { depVersions: depVersionMap } : {}),
  };
}
