import { NewsConflict } from "@/lib/news/lifecycle";
import { writeOptionsSchema } from "@/lib/news/lifecycle-contract";
import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import {
  deleteNewsItem,
  getNewsItemById,
  loadNewsItemRawText,
  updateNewsItem,
} from "@/lib/news/queries";
import { UpdateNewsItemSchema } from "@/lib/news/schemas";

export const dynamic = "force-dynamic";

const DEFAULT_MAX_RAW_CHARS = 12_000;
const MIN_MAX_RAW_CHARS = 500;
const MAX_MAX_RAW_CHARS = 24_000;

function parseMaxRawChars(rawParam: string | null): number {
  if (!rawParam) return DEFAULT_MAX_RAW_CHARS;
  const parsed = Number.parseInt(rawParam, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_RAW_CHARS;
  return Math.min(MAX_MAX_RAW_CHARS, Math.max(MIN_MAX_RAW_CHARS, parsed));
}

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const item = await getNewsItemById(id);
    if (!item) {
      return NextResponse.json({ error: "News item not found" }, { status: 404 });
    }
    const includeRawText = req.nextUrl.searchParams.get("includeRawText") === "true";
    if (!includeRawText) {
      return NextResponse.json({ item }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    const maxRawChars = parseMaxRawChars(req.nextUrl.searchParams.get("maxRawChars"));
    const { rawText, rawTextTruncated, rawTextSource } = await loadNewsItemRawText(id, maxRawChars);
    return NextResponse.json(
      { item, rawText, rawTextTruncated, rawTextSource },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("[API GET /api/news/[id]] Error:", error);
    return NextResponse.json({ error: "Failed to load news item" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = UpdateNewsItemSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const request = writeOptionsSchema.safeParse(rawBody);
  if (!request.success) return NextResponse.json({ error: "Invalid options" }, { status: 400 });
  const undoIds: string[] | undefined = request.data.undoable ? [] : undefined;
  const options = { ...request.data, undoIds };
  try {
    const { id } = await context.params;
    const item = await updateNewsItem(id, parsed.data, options);
    if (!item) {
      return NextResponse.json({ error: "News item not found" }, { status: 404 });
    }
    return NextResponse.json(
      { item, undoIds },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    if (error instanceof NewsConflict)
      return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[API PATCH /api/news/[id]] Error:", error);
    return NextResponse.json({ error: "Failed to update news item" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const deleted = await deleteNewsItem(id);
    if (!deleted) {
      return NextResponse.json({ error: "News item not found" }, { status: 404 });
    }
    return NextResponse.json(
      { deleted: true },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("[API DELETE /api/news/[id]] Error:", error);
    return NextResponse.json({ error: "Failed to delete news item" }, { status: 500 });
  }
}
