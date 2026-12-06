import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { prisma } from "@/lib/prisma";
import { getNewsRawText } from "@/lib/r2-private";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/v1/roadmaps/provenance/[id]/snapshot — Owner only.
 * Resolves a KnowledgeProvenance row by `id` or `claimRefKey` and returns its immutable R2 raw text snapshot.
 */
export async function GET(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const key = id.trim();
    if (!key) {
      return NextResponse.json({ error: "Missing provenance identifier" }, { status: 400 });
    }

    const row = await prisma.knowledgeProvenance.findFirst({
      where: { OR: [{ id: key }, { claimRefKey: key }] },
      select: {
        id: true,
        claimRefKey: true,
        sourceName: true,
        sourceTitle: true,
        sourceUrl: true,
        snapshotR2Key: true,
        collectedAt: true,
      },
    });
    if (!row || !row.snapshotR2Key) {
      return NextResponse.json({ error: "Snapshot not found" }, { status: 404 });
    }

    const rawText = await getNewsRawText(row.snapshotR2Key);
    if (!rawText) {
      return NextResponse.json({ error: "Snapshot content unavailable" }, { status: 404 });
    }

    return NextResponse.json(
      {
        claimRefKey: row.claimRefKey,
        sourceName: row.sourceName,
        sourceTitle: row.sourceTitle,
        sourceUrl: row.sourceUrl,
        collectedAt: row.collectedAt.toISOString(),
        rawText,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("[API GET /api/v1/roadmaps/provenance/[id]/snapshot] Error:", error);
    return NextResponse.json({ error: "Failed to load provenance snapshot" }, { status: 500 });
  }
}
