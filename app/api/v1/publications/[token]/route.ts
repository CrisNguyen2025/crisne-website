import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { resolvePublication } from "@/lib/publication/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

/** Owner maps a `/p/<token>` link back to its item, so an agent can read and edit the original (ADR-0022). */
export async function GET(req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { token } = await context.params;
    const target = await resolvePublication(token);
    if (!target) {
      return NextResponse.json(
        { error: "Publication not found or revoked" },
        { status: 404, headers: NO_STORE }
      );
    }
    return NextResponse.json(target, { headers: NO_STORE });
  } catch (error) {
    console.error("[API GET /api/v1/publications/[token]] Error:", error);
    return NextResponse.json({ error: "Failed to resolve publication" }, { status: 500 });
  }
}
