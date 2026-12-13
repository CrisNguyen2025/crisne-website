import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret, isConnectorEncryptionConfigured } from "./crypto";
import {
  extractCanonicalTechVersions,
  fetchGithubRepoManifests,
  fetchGithubViewer,
  GithubAuthError,
  normalizeDetectedTechStack,
} from "./github-client";
import {
  DEFAULT_GITHUB_CONFIG,
  GITHUB_PROVIDER,
  MAX_GITHUB_REPOS,
  parseGithubConfigJson,
  type GithubConnectorConfig,
  type GithubConnectorStatusPayload,
  type GithubScanResult,
} from "./schemas";

export class GithubConnectorStateError extends Error {
  readonly code:
    | "GITHUB_NOT_CONNECTED"
    | "GITHUB_TOKEN_INVALID"
    | "GITHUB_CONFIG_MISSING"
    | "GITHUB_NO_REPOS";

  constructor(
    code:
      | "GITHUB_NOT_CONNECTED"
      | "GITHUB_TOKEN_INVALID"
      | "GITHUB_CONFIG_MISSING"
      | "GITHUB_NO_REPOS",
    message: string
  ) {
    super(message);
    this.code = code;
  }
}

export async function getGithubConnectorStatus(): Promise<GithubConnectorStatusPayload> {
  const row = await prisma.ownerConnector.findUnique({
    where: { provider: GITHUB_PROVIDER },
  });
  if (!row) {
    return {
      connected: false,
      status: "disconnected",
      accountLogin: null,
      config: { ...DEFAULT_GITHUB_CONFIG },
    };
  }
  const config = parseGithubConfigJson(row.configJson);
  const statusValue =
    row.status === "expired" || row.status === "error" ? row.status : "connected";
  return {
    connected: statusValue === "connected",
    status: statusValue,
    accountLogin: row.accountEmail || null,
    config,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    lastError: row.lastError ?? null,
  };
}

export async function upsertGithubConnectorConfig(input: {
  personalAccessToken?: string;
  selectedRepos?: string[];
}): Promise<GithubConnectorStatusPayload> {
  if (!isConnectorEncryptionConfigured()) {
    throw new GithubConnectorStateError(
      "GITHUB_CONFIG_MISSING",
      "Thiếu biến môi trường CONNECTOR_ENCRYPTION_KEY để mã hoá token."
    );
  }

  const existing = await prisma.ownerConnector.findUnique({
    where: { provider: GITHUB_PROVIDER },
  });
  const prevConfig = parseGithubConfigJson(existing?.configJson);
  const nextConfig: GithubConnectorConfig = {
    selectedRepos:
      input.selectedRepos !== undefined
        ? Array.from(new Set(input.selectedRepos)).slice(0, MAX_GITHUB_REPOS)
        : prevConfig.selectedRepos,
  };

  const pat = input.personalAccessToken?.trim();
  if (!pat && !existing) {
    throw new GithubConnectorStateError(
      "GITHUB_NOT_CONNECTED",
      "Vui lòng cung cấp fine-grained Personal Access Token lần đầu kết nối."
    );
  }

  let accountLogin = existing?.accountEmail ?? "";
  let encryptedAccess = existing?.encryptedAccessToken ?? null;
  let encryptedRefresh = existing?.encryptedRefreshToken ?? "";

  if (pat) {
    const viewer = await fetchGithubViewer(pat);
    accountLogin = viewer.login;
    encryptedAccess = encryptSecret(pat);
    encryptedRefresh = encryptSecret("github-pat");
  }

  await prisma.ownerConnector.upsert({
    where: { provider: GITHUB_PROVIDER },
    create: {
      provider: GITHUB_PROVIDER,
      status: "connected",
      accountEmail: accountLogin,
      encryptedRefreshToken: encryptedRefresh,
      encryptedAccessToken: encryptedAccess,
      scopes: "contents:read",
      configJson: JSON.stringify(nextConfig),
      lastError: null,
    },
    update: {
      status: "connected",
      accountEmail: accountLogin,
      ...(encryptedAccess ? { encryptedAccessToken: encryptedAccess } : {}),
      ...(encryptedRefresh ? { encryptedRefreshToken: encryptedRefresh } : {}),
      configJson: JSON.stringify(nextConfig),
      lastError: null,
    },
  });

  return getGithubConnectorStatus();
}

export async function disconnectGithubConnector(): Promise<void> {
  await prisma.ownerConnector.deleteMany({
    where: { provider: GITHUB_PROVIDER },
  });
}

function mergeScannedDepVersions(
  reposScanned: ReadonlyArray<{ depVersions?: Record<string, string> }>
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const repoEntry of reposScanned) {
    for (const [dep, ver] of Object.entries(repoEntry.depVersions ?? {})) {
      if (ver && !merged[dep]) {
        merged[dep] = ver;
      }
    }
  }
  return merged;
}

export async function scanGithubTechstack(overrideRepos?: string[]): Promise<GithubScanResult> {
  if (!isConnectorEncryptionConfigured()) {
    throw new GithubConnectorStateError(
      "GITHUB_CONFIG_MISSING",
      "CONNECTOR_ENCRYPTION_KEY is not configured"
    );
  }

  const row = await prisma.ownerConnector.findUnique({
    where: { provider: GITHUB_PROVIDER },
  });
  if (!row || !row.encryptedAccessToken) {
    throw new GithubConnectorStateError(
      "GITHUB_NOT_CONNECTED",
      "GitHub Connector chưa được kết nối."
    );
  }

  const config = parseGithubConfigJson(row.configJson);
  const targetRepos = Array.from(
    new Set((overrideRepos && overrideRepos.length > 0 ? overrideRepos : config.selectedRepos))
  ).slice(0, MAX_GITHUB_REPOS);

  if (targetRepos.length === 0) {
    throw new GithubConnectorStateError(
      "GITHUB_NO_REPOS",
      "Chưa chọn repository nào để quét manifest."
    );
  }

  const token = decryptSecret(row.encryptedAccessToken);
  try {
    const reposScanned = await Promise.all(
      targetRepos.map((repo) => fetchGithubRepoManifests(token, repo))
    );
    const allDeps = reposScanned.flatMap((r) => r.dependencies);
    const detectedTech = normalizeDetectedTechStack(allDeps);
    const mergedDepVersions = mergeScannedDepVersions(reposScanned);
    const techVersions = extractCanonicalTechVersions(mergedDepVersions);
    const nextConfig: GithubConnectorConfig = {
      ...config,
      cachedDetectedTech: detectedTech,
      cachedTechVersions: techVersions,
    };

    await prisma.ownerConnector.update({
      where: { id: row.id },
      data: {
        status: "connected",
        configJson: JSON.stringify(nextConfig),
        lastSyncedAt: new Date(),
        lastError: null,
      },
    });

    return {
      accountLogin: row.accountEmail,
      reposScanned,
      detectedTech,
      techVersions,
    };
  } catch (err) {
    if (err instanceof GithubAuthError && err.code === "GITHUB_TOKEN_INVALID") {
      await prisma.ownerConnector.update({
        where: { id: row.id },
        data: { status: "expired", lastError: "GITHUB_TOKEN_INVALID" },
      });
      throw new GithubConnectorStateError("GITHUB_TOKEN_INVALID", err.message);
    }
    throw err;
  }
}
