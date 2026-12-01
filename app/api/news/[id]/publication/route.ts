import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { prisma } from "@/lib/prisma";
import { publicationPath } from "@/lib/publication/paths";
import { publish, unpublish } from "@/lib/publication/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

/** Owner publishes a News Item as an unlisted read-only link (ADR-0022). Publishing again keeps the link. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const exists = await prisma.newsItem.findUnique({ where: { id }, select: { id: true } });
    if (!exists) {
      return NextResponse.json({ error: "News item not found" }, { status: 404 });
    }
    const token = await publish({ type: "news_item", id });
    return NextResponse.json({ token, path: publicationPath(token) }, { headers: NO_STORE });
  } catch (error) {
    console.error("[API POST /api/news/[id]/publication] Error:", error);
    return NextResponse.json({ error: "Failed to publish news item" }, { status: 500 });
  }
}

/** Revokes the link; it stops working at once. Idempotent: an unpublished item also returns 204. */
export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    await unpublish({ type: "news_item", id });
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    console.error("[API DELETE /api/news/[id]/publication] Error:", error);
    return NextResponse.json({ error: "Failed to unpublish news item" }, { status: 500 });
  }
}
