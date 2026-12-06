import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { checkNewsWorkerHealth } from "@/lib/news/worker-health";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const includeStats = req.nextUrl.searchParams.get("includeStats") === "1";
  const payload = includeStats
    ? await checkNewsWorkerHealth(3_000, { includeStats: true })
    : await checkNewsWorkerHealth();
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
