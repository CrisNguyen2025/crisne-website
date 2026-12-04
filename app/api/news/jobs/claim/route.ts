import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { claimNextIngestJob } from "@/lib/news/ingest";
import { ClaimJobRequestSchema, type IngestJobKind } from "@/lib/news/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let supportedKinds: IngestJobKind[] = ["process"];
  try {
    const rawText = await req.text();
    if (rawText.trim()) {
      const parsed = ClaimJobRequestSchema.safeParse(JSON.parse(rawText));
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Validation failed", issues: parsed.error.issues },
          { status: 400 }
        );
      }
      if (parsed.data.supportedKinds) {
        supportedKinds = parsed.data.supportedKinds;
      }
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const job = await claimNextIngestJob(supportedKinds);
    return NextResponse.json(
      { job },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("[API POST /api/news/jobs/claim] Error:", error);
    return NextResponse.json({ error: "Failed to claim ingest job" }, { status: 500 });
  }
}
