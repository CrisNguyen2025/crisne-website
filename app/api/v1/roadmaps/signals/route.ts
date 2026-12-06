import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { prisma } from "@/lib/prisma";
import { isMissingTableError } from "@/lib/provenance/relations";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const SignalsQuerySchema = z.object({
  topicSlug: z.string().trim().max(128).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

const LESSON_SUMMARY_SELECT = {
  id: true,
  slug: true,
  title: true,
  section: true,
  roadmap: { select: { slug: true, title: true } },
} as const;

async function loadRelationSignals(
  topicSlug: string | undefined,
  limit: number
) {
  try {
    const [contradictionRows, prerequisiteRows] = await Promise.all([
      prisma.knowledgeRelation.findMany({
        where: {
          relationType: "contradicts",
          status: { not: "dismissed" },
          ...(topicSlug
            ? {
                OR: [
                  { fromLesson: { roadmap: { slug: topicSlug } } },
                  { toLesson: { roadmap: { slug: topicSlug } } },
                ],
              }
            : {}),
        },
        include: {
          fromLesson: { select: LESSON_SUMMARY_SELECT },
          toLesson: { select: LESSON_SUMMARY_SELECT },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      prisma.knowledgeRelation.findMany({
        where: { relationType: "prerequisite", status: { not: "dismissed" } },
        select: { fromLessonId: true },
      }),
    ]);

    const contradicts = contradictionRows.map((row) => ({
      lessonId: row.fromLesson.id,
      lessonSlug: row.fromLesson.slug || row.fromLesson.id,
      title: row.fromLesson.title,
      roadmapSlug: row.fromLesson.roadmap.slug,
      roadmapTitle: row.fromLesson.roadmap.title,
      relatedLessonId: row.toLesson.id,
      relatedLessonSlug: row.toLesson.slug || row.toLesson.id,
      relatedTitle: row.toLesson.title,
      status: row.status,
      note: row.note ?? null,
    }));
    const prerequisiteIds = Array.from(
      new Set(prerequisiteRows.map((r) => r.fromLessonId))
    );
    return { contradicts, prerequisiteIds };
  } catch (error) {
    if (isMissingTableError(error, "KnowledgeRelation")) {
      return { contradicts: [], prerequisiteIds: [] };
    }
    throw error;
  }
}

async function loadPendingNewsCount(): Promise<number> {
  if (typeof prisma.newsItem?.count !== "function") return 0;
  try {
    return await prisma.newsItem.count({
      where: { archivedAt: null, ingestStatus: "ready" },
    });
  } catch (error) {
    if (isMissingTableError(error, "NewsItem")) return 0;
    throw error;
  }
}

// GET /api/v1/roadmaps/signals — Owner-only action signals (contradicts, prerequisiteIds, pendingNewsCount)
export async function GET(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const sp = req.nextUrl.searchParams;
  const parsed = SignalsQuerySchema.safeParse({
    topicSlug: sp.get("topicSlug") || undefined,
    limit: sp.get("limit") || undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Tham số truy vấn không hợp lệ." },
      { status: 400 }
    );
  }

  try {
    const [{ contradicts, prerequisiteIds }, pendingNewsCount] =
      await Promise.all([
        loadRelationSignals(parsed.data.topicSlug, parsed.data.limit),
        loadPendingNewsCount(),
      ]);
    return NextResponse.json(
      { contradicts, prerequisiteIds, pendingNewsCount },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("[API GET /api/v1/roadmaps/signals] Error:", error);
    return NextResponse.json(
      { error: "Không thể tải tín hiệu hành động." },
      { status: 500 }
    );
  }
}
