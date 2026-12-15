import { NewsConflict } from "@/lib/news/lifecycle";
import { writeOptionsSchema } from "@/lib/news/lifecycle-contract";
import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { runBulkNewsAction } from "@/lib/news/queries";
import { BulkNewsActionRequestSchema } from "@/lib/news/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = BulkNewsActionRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const request = writeOptionsSchema.safeParse(rawBody);
  if (!request.success) return NextResponse.json({ error: "Invalid options" }, { status: 400 });
  const undoIds: string[] | undefined = request.data.undoable ? [] : undefined;
  const options = { ...request.data, undoIds };
  try {
    const result = await runBulkNewsAction(parsed.data.ids, parsed.data.action, options);
    return NextResponse.json(
      { ...result, undoIds },
      {
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  } catch (error) {
    if (error instanceof NewsConflict)
      return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[API POST /api/news/bulk] Error:", error);
    return NextResponse.json({ error: "Failed to run bulk action" }, { status: 500 });
  }
}
