import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { updateIngestJobStage } from "@/lib/news/ingest";
import { JobStageUpdateRequestSchema } from "@/lib/news/schemas";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = JobStageUpdateRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const { id } = await context.params;
    const updated = await updateIngestJobStage(id, parsed.data.stage);
    if (!updated) {
      return NextResponse.json(
        { error: "Running ingest job not found" },
        { status: 404 }
      );
    }
    return NextResponse.json(updated, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[API POST /api/news/jobs/[id]/stage] Error:", error);
    return NextResponse.json({ error: "Failed to update ingest job stage" }, { status: 500 });
  }
}
