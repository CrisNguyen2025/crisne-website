import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { publicationPath } from "@/lib/publication/paths";
import { ensureSectionId, findSectionId } from "@/lib/publication/section-target";
import { publish, unpublish } from "@/lib/publication/service";
import { findTopic } from "@/lib/roadmap/resolveRoadmap";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

interface RouteContext {
  params: Promise<{ slug: string }>;
}

/** The Section is named in `?section=`, like the other Section actions. */
const sectionName = (req: NextRequest): string => req.nextUrl.searchParams.get("section")?.trim() ?? "";

/** Owner publishes one Section of a Topic as an unlisted read-only link (ADR-0037). */
export async function POST(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { slug } = await context.params;
    const name = sectionName(req);
    if (!name) return NextResponse.json({ error: "section is required" }, { status: 400 });
    const topic = await findTopic(slug);
    const sectionId = topic ? await ensureSectionId(topic.id, name) : null;
    if (!sectionId) return NextResponse.json({ error: "Section not found" }, { status: 404 });
    const token = await publish({ type: "section", id: sectionId });
    return NextResponse.json({ token, path: publicationPath(token) }, { headers: NO_STORE });
  } catch (error) {
    console.error("[API POST /api/v1/roadmaps/[slug]/sections/publication] Error:", error);
    return NextResponse.json({ error: "Failed to publish section" }, { status: 500 });
  }
}

/** Revokes the Section link immediately (idempotent 204). */
export async function DELETE(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { slug } = await context.params;
    const name = sectionName(req);
    if (!name) return NextResponse.json({ error: "section is required" }, { status: 400 });
    const topic = await findTopic(slug);
    const sectionId = topic ? await findSectionId(topic.id, name) : null;
    if (sectionId) await unpublish({ type: "section", id: sectionId });
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    console.error("[API DELETE /api/v1/roadmaps/[slug]/sections/publication] Error:", error);
    return NextResponse.json({ error: "Failed to unpublish section" }, { status: 500 });
  }
}
