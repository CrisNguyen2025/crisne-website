import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { findLessonInScope, loadPublicationScope } from "@/lib/publication/outline-adapter";
import { resolvePublication } from "@/lib/publication/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

const notFound = () =>
  NextResponse.json({ error: "Publication not found or revoked" }, { status: 404, headers: NO_STORE });

/**
 * Owner maps a `/p/<token>` link back to its item, so an agent can read and edit the original (ADR-0022).
 * A Topic or Section link also returns its Lessons; `?lesson=<slug>` resolves one of them (ADR-0037).
 */
export async function GET(req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { token } = await context.params;
    const target = await resolvePublication(token);
    if (!target) return notFound();

    const lessonSlug = req.nextUrl.searchParams.get("lesson");
    if (target.type !== "topic" && target.type !== "section") {
      return lessonSlug ? notFound() : NextResponse.json(target, { headers: NO_STORE });
    }
    if (lessonSlug) {
      const id = await findLessonInScope(target, lessonSlug);
      return id ? NextResponse.json({ type: "lesson", id }, { headers: NO_STORE }) : notFound();
    }
    const scope = await loadPublicationScope(target);
    return scope ? NextResponse.json({ ...target, ...scope }, { headers: NO_STORE }) : notFound();
  } catch (error) {
    console.error("[API GET /api/v1/publications/[token]] Error:", error);
    return NextResponse.json({ error: "Failed to resolve publication" }, { status: 500 });
  }
}
