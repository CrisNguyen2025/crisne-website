import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import {
  SourceDiscoveryCompleteSchema,
  SourceDiscoveryConflictError,
  completeSourceDiscoveryJob,
} from "@/lib/news/source-discovery";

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

  const parsed = SourceDiscoveryCompleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const { id } = await context.params;
    const result = await completeSourceDiscoveryJob(id, parsed.data);
    if (!result) {
      return NextResponse.json({ error: "Source discovery job not found" }, { status: 404 });
    }
    return NextResponse.json(
      { result },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    if (error instanceof SourceDiscoveryConflictError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[API POST /api/news/sources/jobs/[id]/complete] Error:", error);
    return NextResponse.json({ error: "Failed to complete source discovery job" }, { status: 500 });
  }
}
