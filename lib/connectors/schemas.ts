import { z } from "zod";

export const GMAIL_PROVIDER = "gmail";

export const GmailConfigSchema = z
  .object({
    allowedLabelIds: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
    defaultQuery: z.string().trim().max(200).optional(),
    maxEmails: z.number().int().min(1).max(5).optional(),
    excludeSensitiveSubjects: z.boolean().optional(),
  })
  .strict();

export type GmailConnectorConfig = {
  allowedLabelIds: string[];
  defaultQuery: string;
  maxEmails: number;
  excludeSensitiveSubjects: boolean;
};

export const GmailQuerySchema = z
  .object({
    query: z.string().trim().max(300).optional(),
    maxResults: z.number().int().min(1).max(5).optional(),
  })
  .strict();

export const DEFAULT_GMAIL_CONFIG: GmailConnectorConfig = {
  allowedLabelIds: [],
  defaultQuery: "newer_than:14d",
  maxEmails: 5,
  excludeSensitiveSubjects: true,
};

export function parseGmailConfigJson(raw: string | null | undefined): GmailConnectorConfig {
  if (!raw) return { ...DEFAULT_GMAIL_CONFIG };
  try {
    const parsed = GmailConfigSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return { ...DEFAULT_GMAIL_CONFIG };
    return {
      allowedLabelIds: parsed.data.allowedLabelIds ?? [],
      defaultQuery: parsed.data.defaultQuery ?? DEFAULT_GMAIL_CONFIG.defaultQuery,
      maxEmails: parsed.data.maxEmails ?? DEFAULT_GMAIL_CONFIG.maxEmails,
      excludeSensitiveSubjects:
        parsed.data.excludeSensitiveSubjects ?? DEFAULT_GMAIL_CONFIG.excludeSensitiveSubjects,
    };
  } catch {
    return { ...DEFAULT_GMAIL_CONFIG };
  }
}

export function mergeGmailConfig(
  current: GmailConnectorConfig,
  patch: z.infer<typeof GmailConfigSchema>
): GmailConnectorConfig {
  return {
    allowedLabelIds: patch.allowedLabelIds ?? current.allowedLabelIds,
    defaultQuery: patch.defaultQuery ?? current.defaultQuery,
    maxEmails: patch.maxEmails ?? current.maxEmails,
    excludeSensitiveSubjects: patch.excludeSensitiveSubjects ?? current.excludeSensitiveSubjects,
  };
}

export interface GmailLabelOption {
  id: string;
  name: string;
}

export interface GmailConnectorStatusPayload {
  connected: boolean;
  status: "disconnected" | "connected" | "expired" | "error";
  accountEmail: string | null;
  config: GmailConnectorConfig;
  labels?: GmailLabelOption[];
  lastSyncedAt?: string | null;
  lastError?: string | null;
}

export interface SanitizedGmailMessage {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  body: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// GitHub Repo Connector Schemas (ADR-0026): manifest-only techstack radar
// ─────────────────────────────────────────────────────────────────────────────

export const GITHUB_PROVIDER = "github";
export const MAX_GITHUB_REPOS = 10;

export const GithubRepoSlugSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_.-]{1,80}\/[A-Za-z0-9_.-]{1,100}$/, "Repo phải có dạng owner/repo");

export const GithubConfigSchema = z
  .object({
    personalAccessToken: z.string().trim().min(10).max(256).optional(),
    selectedRepos: z.array(GithubRepoSlugSchema).max(MAX_GITHUB_REPOS).optional(),
  })
  .strict();

export const GithubScanSchema = z
  .object({
    repos: z.array(GithubRepoSlugSchema).min(1).max(MAX_GITHUB_REPOS).optional(),
  })
  .strict();

export interface GithubConnectorConfig {
  selectedRepos: string[];
}

export const DEFAULT_GITHUB_CONFIG: GithubConnectorConfig = {
  selectedRepos: [],
};

export function parseGithubConfigJson(raw: string | null | undefined): GithubConnectorConfig {
  if (!raw) return { ...DEFAULT_GITHUB_CONFIG };
  try {
    const parsed = z
      .object({ selectedRepos: z.array(GithubRepoSlugSchema).max(MAX_GITHUB_REPOS).optional() })
      .safeParse(JSON.parse(raw));
    if (!parsed.success) return { ...DEFAULT_GITHUB_CONFIG };
    return {
      selectedRepos: Array.from(new Set(parsed.data.selectedRepos ?? [])).slice(0, MAX_GITHUB_REPOS),
    };
  } catch {
    return { ...DEFAULT_GITHUB_CONFIG };
  }
}

export interface GithubConnectorStatusPayload {
  connected: boolean;
  status: "disconnected" | "connected" | "expired" | "error";
  accountLogin: string | null;
  config: GithubConnectorConfig;
  lastSyncedAt?: string | null;
  lastError?: string | null;
}

export interface RepoManifestSummary {
  repo: string;
  manifestsFound: string[];
  dependencies: string[];
}

export interface GithubScanResult {
  accountLogin: string;
  reposScanned: RepoManifestSummary[];
  detectedTech: string[];
}
