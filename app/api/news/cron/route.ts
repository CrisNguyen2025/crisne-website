import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { purgeExpiredDismissedNewsItems } from "@/lib/news/purge";
import { syncNewsSourcesCron } from "@/lib/news/rss-fetcher";
import { CronSyncRequestSchema } from "@/lib/news/schemas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function normalizeSecret(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    const unquoted = trimmed.slice(1, -1).trim();
    return unquoted || null;
  }
  return trimmed;
}

function extractProvidedCronSecret(req: Request): string | null {
  const authHeader = req.headers.get("authorization")?.trim() ?? "";
  if (authHeader.length > 7 && authHeader.slice(0, 7).toLowerCase() === "bearer ") {
    return normalizeSecret(authHeader.slice(7));
  }
  return normalizeSecret(req.headers.get("x-cron-secret"));
}

function hasValidCronSecret(req: Request): boolean {
  const expected = normalizeSecret(process.env.CRON_SECRET);
  const provided = extractProvidedCronSecret(req);
  if (!expected || !provided) return false;

  const expectedBuf = Buffer.from(expected);
  const providedBuf = Buffer.from(provided);
  return (
    expectedBuf.length === providedBuf.length &&
    timingSafeEqual(expectedBuf, providedBuf)
  );
}

function logCronAuthFailure(hasExpectedSecret: boolean, hasProvidedSecret: boolean, isVercelCronUa: boolean): void {
  if (!hasExpectedSecret) {
    console.error("[API /api/news/cron] CRON_SECRET is not configured on server");
    return;
  }
  if (hasProvidedSecret) {
    console.error("[API /api/news/cron] Invalid cron secret provided");
    return;
  }
  if (isVercelCronUa) {
    console.error("[API /api/news/cron] Request from vercel-cron missing Authorization header");
  }
}

async function authorizeCronRequest(req: NextRequest): Promise<Response | null> {
  if (hasValidCronSecret(req)) {
    return null;
  }

  const hasProvidedSecret = Boolean(extractProvidedCronSecret(req));
  const isVercelCronUa = Boolean(req.headers.get("user-agent")?.startsWith("vercel-cron/"));
  const hasCronAttempt = hasProvidedSecret || isVercelCronUa;
  if (hasCronAttempt) {
    logCronAuthFailure(Boolean(normalizeSecret(process.env.CRON_SECRET)), hasProvidedSecret, isVercelCronUa);
    const rateLimit = checkRateLimit(req, {
      key: "news-cron-auth-fail",
      limit: 10,
      windowMs: 5 * 60_000,
    });
    if (!rateLimit.isAllowed) {
      return NextResponse.json(
        { error: "Too many failed cron authentication attempts" },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
        }
      );
    }
  }

  return requireWriteAccess(req);
}

async function handleCronSync(
  rawPayload: unknown,
  method: "GET" | "POST",
  isScheduled: boolean
) {
  const parsed = CronSyncRequestSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const summary = await syncNewsSourcesCron({
      sourceId: parsed.data.sourceId,
      maxItemsPerSource: parsed.data.maxItemsPerSource,
      backfillDays: parsed.data.backfillDays,
      force: parsed.data.force,
      // The daily Vercel Cron honours each source's fetchIntervalDays; "Quét tất cả ngay" from the UI pulls everything
      onlyDue: isScheduled,
    });
    if (isScheduled && !parsed.data.sourceId) {
      try {
        const purgeRes = await purgeExpiredDismissedNewsItems();
        summary.purgedDismissed = purgeRes.purgedCount;
      } catch (purgeError) {
        console.error(`[API ${method} /api/news/cron] Purge error:`, purgeError);
      }
    }
    return NextResponse.json(summary, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error(`[API ${method} /api/news/cron] Error:`, error);
    return NextResponse.json({ error: "Failed to run RSS cron sync" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const denied = await authorizeCronRequest(req);
  if (denied) return denied;

  const sp = req.nextUrl.searchParams;
  const rawMax = sp.get("maxItemsPerSource");
  const rawForce = sp.get("force");
  const rawPayload = {
    ...(sp.get("sourceId") ? { sourceId: sp.get("sourceId") } : {}),
    ...(rawMax !== null && rawMax !== "" ? { maxItemsPerSource: Number(rawMax) } : {}),
    ...(rawForce === "true" ? { force: true } : {}),
  };

  return handleCronSync(rawPayload, "GET", hasValidCronSecret(req));
}

export async function POST(req: NextRequest) {
  const denied = await authorizeCronRequest(req);
  if (denied) return denied;

  let rawBody: unknown = {};
  try {
    const text = await req.text();
    if (text.trim()) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  return handleCronSync(rawBody, "POST", hasValidCronSecret(req));
}
