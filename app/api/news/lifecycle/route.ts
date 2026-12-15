import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { lifecycleSchema } from "@/lib/news/lifecycle-contract";
import { manageNews } from "@/lib/news/manage";
import { NewsConflict } from "@/lib/news/lifecycle";

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;
  const parsed = lifecycleSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "Thao tác không hợp lệ." }, { status: 400 });
  try {
    return NextResponse.json(await manageNews(parsed.data), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof NewsConflict)
      return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[API POST /api/news/lifecycle]", error);
    return NextResponse.json({ error: "Không thể cập nhật tin." }, { status: 500 });
  }
}
