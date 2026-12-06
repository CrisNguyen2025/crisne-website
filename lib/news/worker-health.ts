import { prisma } from "@/lib/prisma";
import { trimTrailingChar } from "@/lib/utils";
import type { NewsWorkerHealthDto, NewsWorkerStatsDto } from "./schemas";

async function collectQueueCounts(): Promise<
  Pick<NewsWorkerStatsDto, "pendingIngest" | "pendingDiscovery" | "failedLast24h">
> {
  try {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [pendingIngest, pendingDiscovery, failedLast24h] = await Promise.all([
      prisma.ingestJob.count({ where: { status: { in: ["pending", "processing"] } } }),
      prisma.sourceDiscoveryJob.count({ where: { status: { in: ["pending", "processing"] } } }),
      prisma.ingestJob.count({ where: { status: "failed", updatedAt: { gte: since24h } } }),
    ]);
    return { pendingIngest, pendingDiscovery, failedLast24h };
  } catch {
    return { pendingIngest: 0, pendingDiscovery: 0, failedLast24h: 0 };
  }
}

async function fetchWorkerInternalStats(
  baseUrl: string,
  timeoutMs: number
): Promise<Partial<NewsWorkerStatsDto>> {
  const internalKey = process.env.NEWS_WORKER_INTERNAL_KEY?.trim();
  if (!internalKey) return {};
  try {
    const res = await fetch(`${trimTrailingChar(baseUrl, "/")}/internal/stats`, {
      method: "GET",
      headers: { "x-internal-key": internalKey },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return {};
    const body = (await res.json()) as Record<string, unknown>;
    return {
      ...(typeof body.inFlightJobs === "number" ? { inFlightJobs: body.inFlightJobs } : {}),
      ...(typeof body.maxConcurrency === "number" ? { maxConcurrency: body.maxConcurrency } : {}),
      ...(typeof body.geminiKeysCoolingDown === "number"
        ? { geminiKeysCoolingDown: body.geminiKeysCoolingDown }
        : {}),
      ...(typeof body.groqKeysCoolingDown === "number"
        ? { groqKeysCoolingDown: body.groqKeysCoolingDown }
        : {}),
    };
  } catch {
    return {};
  }
}

/** Checks whether NEWS_WORKER_URL is configured and reachable via `/health`, with optional queue & worker telemetry. */
export async function checkNewsWorkerHealth(
  timeoutMs = 3_000,
  options?: { includeStats?: boolean }
): Promise<NewsWorkerHealthDto> {
  const baseUrl = process.env.NEWS_WORKER_URL?.trim();
  if (!baseUrl) {
    return { configured: false, status: "unconfigured" };
  }

  let status: "ok" | "offline" = "offline";
  try {
    const res = await fetch(`${trimTrailingChar(baseUrl, "/")}/health`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = res.ok ? "ok" : "offline";
  } catch {
    status = "offline";
  }

  if (!options?.includeStats) {
    return { configured: true, status };
  }

  const [queueCounts, runtimeStats] = await Promise.all([
    collectQueueCounts(),
    status === "ok" ? fetchWorkerInternalStats(baseUrl, timeoutMs) : Promise.resolve({}),
  ]);

  return {
    configured: true,
    status,
    stats: {
      ...runtimeStats,
      ...queueCounts,
    },
  };
}
