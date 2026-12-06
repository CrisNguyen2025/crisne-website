import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { triggerNewsAnalysisPass } from "@/lib/news/ingest";
import { activateNewsItemAnalysis } from "@/lib/news/queries";
import {
  ActivateNewsAnalysisRequestSchema,
  AnalyzeNewsItemRequestSchema,
} from "@/lib/news/schemas";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = AnalyzeNewsItemRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const { id } = await context.params;
    const result = await triggerNewsAnalysisPass(id, parsed.data);
    if (!result) {
      return NextResponse.json({ error: "News item not found" }, { status: 404 });
    }
    return NextResponse.json(result, {
      status: 202,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[API POST /api/news/[id]/analyze] Error:", error);
    return NextResponse.json({ error: "Failed to trigger news analysis pass" }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ActivateNewsAnalysisRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const { id } = await context.params;
    const item = await activateNewsItemAnalysis(id, parsed.data.activeAnalysisId);
    if (!item) {
      return NextResponse.json({ error: "Analysis or news item not found" }, { status: 404 });
    }
    return NextResponse.json(
      { item },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("[API PATCH /api/news/[id]/analyze] Error:", error);
    return NextResponse.json({ error: "Failed to activate news analysis" }, { status: 500 });
  }
}
