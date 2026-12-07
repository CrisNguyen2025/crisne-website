import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { queryNewsFeed } from "@/lib/news/queries";
import {
  IngestStatusSchema,
  NewsContentTypeTagSchema,
  NewsFeedSortSchema,
  NewsFeedViewSchema,
  NewsOriginSchema,
  ReadStateSchema,
  SignalLevelSchema,
} from "@/lib/news/schemas";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const sp = req.nextUrl.searchParams;
  const viewParsed = NewsFeedViewSchema.safeParse(sp.get("view") ?? undefined);
  const originParsed = NewsOriginSchema.safeParse(sp.get("origin") ?? undefined);
  const contentTypeParsed = NewsContentTypeTagSchema.safeParse(sp.get("contentType") ?? undefined);
  const signalLevelParsed = SignalLevelSchema.safeParse(
    sp.get("signal") ?? sp.get("signalLevel") ?? undefined
  );
  const readStateParsed = ReadStateSchema.safeParse(sp.get("readState") ?? undefined);
  const ingestStatusParsed = IngestStatusSchema.safeParse(sp.get("ingestStatus") ?? undefined);
  const sortParsed = NewsFeedSortSchema.safeParse(sp.get("sort") ?? undefined);
  const rawSourceId = sp.get("sourceId")?.trim().slice(0, 64) || undefined;
  const rawTopicSlug =
    sp.get("topic")?.trim().toLowerCase().slice(0, 80) ||
    sp.get("topicSlug")?.trim().toLowerCase().slice(0, 80) ||
    undefined;
  const rawTag = sp.get("tag")?.trim().toLowerCase().slice(0, 64) || undefined;
  const rawQuery = sp.get("q")?.trim().slice(0, 200) || undefined;
  const rawCursor = sp.get("cursor")?.trim().slice(0, 64) || undefined;
  const limitParam = sp.get("limit");
  const parsedLimit = limitParam ? Math.trunc(Number(limitParam)) : 50;
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 300) : 50;

  try {
    const data = await queryNewsFeed({
      view: viewParsed.success ? viewParsed.data : undefined,
      origin: originParsed.success ? originParsed.data : undefined,
      tag: rawTag,
      contentType: contentTypeParsed.success ? contentTypeParsed.data : undefined,
      signalLevel: signalLevelParsed.success ? signalLevelParsed.data : undefined,
      readState: readStateParsed.success ? readStateParsed.data : undefined,
      sourceId: rawSourceId,
      topicSlug: rawTopicSlug,
      ingestStatus: ingestStatusParsed.success ? ingestStatusParsed.data : undefined,
      q: rawQuery,
      sort: sortParsed.success ? sortParsed.data : undefined,
      limit,
      cursor: rawCursor,
    });
    return NextResponse.json(data, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[API GET /api/news] Error:", error);
    return NextResponse.json({ error: "Failed to load news items" }, { status: 500 });
  }
}
