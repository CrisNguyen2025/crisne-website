import { recordDecisions } from "@/lib/news/lifecycle";
import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { mergeIdeStageIntoSummaryMeta } from "@/lib/news/schemas";
import { prisma } from "@/lib/prisma";
import { resolveCompactSummary } from "@/lib/provenance/integrate";
import {
  ArchiveNewsBatchRequestSchema,
  type ArchiveNewsBatchResponse,
} from "@/lib/provenance/schemas";

export const dynamic = "force-dynamic";

/**
 * POST /api/news/archive — Owner only. Compresses reference-only Saved NewsItems directly into
 * `savedArchived` (`archivedAt` + `compactSummary`) without creating a Lesson or KnowledgeRelation.
 */
export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = ArchiveNewsBatchRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const deduped = new Map<string, string | null | undefined>();
    for (const item of parsed.data.items) {
      deduped.set(item.newsItemId, item.compactSummary);
    }
    const targetIds = Array.from(deduped.keys());

    const rows = await prisma.newsItem.findMany({
      where: { id: { in: targetIds } },
      select: {
        id: true,
        title: true,
        tldr: true,
        compactSummary: true,
        isSaved: true,
        sourceId: true,
        reviewStatus: true,
        archivedAt: true,
        triageVersion: true,
        summaryMeta: true,
      },
    });
    if (rows.length !== targetIds.length) {
      return NextResponse.json({ error: "One or more news items not found" }, { status: 404 });
    }
    if (rows.some((row) => row.reviewStatus === "dismissed")) {
      return NextResponse.json(
        { error: "Dismissed items cannot be archived directly", code: "NOT_ARCHIVABLE" },
        { status: 409 }
      );
    }

    const archivedAt = new Date();
    await prisma.$transaction(
      async (tx) => {
        await Promise.all(
          rows.map((row) =>
            tx.newsItem.update({
              where: { id: row.id, triageVersion: row.triageVersion },
              data: {
                isSaved: true,
                archivedAt: row.archivedAt ?? archivedAt,
                triageVersion: { increment: 1 },
                summaryMeta: mergeIdeStageIntoSummaryMeta(row.summaryMeta, null),
                compactSummary: resolveCompactSummary(
                  deduped.get(row.id) ?? row.compactSummary,
                  row.tldr,
                  row.title
                ),
              },
            })
          )
        );
        await recordDecisions(
          tx,
          rows.filter((row) => !row.isSaved).map((row) => ({ ...row, isSaved: true }))
        );
      },
      { timeout: 15000 }
    );

    const response: ArchiveNewsBatchResponse = { archivedCount: rows.length };
    return NextResponse.json(response, {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[API POST /api/news/archive] Error:", error);
    return NextResponse.json({ error: "Failed to archive news items" }, { status: 500 });
  }
}
