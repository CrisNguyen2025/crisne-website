import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { prisma } from "@/lib/prisma";
import { AbotMatchError, fetchMatchLessonsFromAbot } from "@/lib/provenance/match-lessons";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const baseUrl = process.env.RAG_SERVICE_URL;
  const internalKey = process.env.RAG_INTERNAL_KEY;
  if (!baseUrl || !internalKey) {
    return NextResponse.json(
      { error: "Roadmap Assistant chưa được cấu hình." },
      { status: 503 }
    );
  }

  try {
    const { id } = await context.params;
    const newsItem = await prisma.newsItem.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        tldr: true,
        takeaways: true,
        summaryMeta: true,
        tags: true,
      },
    });
    if (!newsItem) {
      return NextResponse.json({ error: "News item not found" }, { status: 404 });
    }

    const body = await fetchMatchLessonsFromAbot(newsItem, { baseUrl, internalKey });
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    if (error instanceof AbotMatchError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[API POST /api/news/[id]/match-lessons] Error:", error);
    return NextResponse.json({ error: "Không thể đối chiếu Lesson liên quan." }, { status: 502 });
  }
}
