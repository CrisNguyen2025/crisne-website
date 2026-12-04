import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { resummarizeNewsItem } from "@/lib/news/ingest";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const result = await resummarizeNewsItem(id);
    if (!result) {
      return NextResponse.json({ error: "News item not found" }, { status: 404 });
    }
    return NextResponse.json(result, {
      status: 202,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[API POST /api/news/[id]/resummarize] Error:", error);
    return NextResponse.json({ error: "Failed to schedule resummarize" }, { status: 500 });
  }
}
