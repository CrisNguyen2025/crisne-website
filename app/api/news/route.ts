import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { queryNewsFeed } from "@/lib/news/queries";
import { parseFeedParams } from "@/lib/news/feed-params";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const data = await queryNewsFeed(parseFeedParams(req.nextUrl.searchParams));
    return NextResponse.json(data, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[API GET /api/news] Error:", error);
    return NextResponse.json({ error: "Failed to load news items" }, { status: 500 });
  }
}
