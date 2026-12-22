import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { publicationPath } from "@/lib/publication/paths";
import { publish, unpublish } from "@/lib/publication/service";
import { findTopic } from "@/lib/roadmap/resolveRoadmap";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

interface RouteContext {
  params: Promise<{ slug: string }>;
}

/** Owner publishes a whole Topic as an unlisted read-only link (ADR-0037). */
export async function POST(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { slug } = await context.params;
    const topic = await findTopic(slug);
    if (!topic) return NextResponse.json({ error: "Topic not found" }, { status: 404 });
    const token = await publish({ type: "topic", id: topic.id });
    return NextResponse.json({ token, path: publicationPath(token) }, { headers: NO_STORE });
  } catch (error) {
    console.error("[API POST /api/v1/roadmaps/[slug]/publication] Error:", error);
    return NextResponse.json({ error: "Failed to publish topic" }, { status: 500 });
  }
}

/** Revokes the Topic link immediately (idempotent 204). */
export async function DELETE(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { slug } = await context.params;
    const topic = await findTopic(slug);
    if (topic) await unpublish({ type: "topic", id: topic.id });
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    console.error("[API DELETE /api/v1/roadmaps/[slug]/publication] Error:", error);
    return NextResponse.json({ error: "Failed to unpublish topic" }, { status: 500 });
  }
}
