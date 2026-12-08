import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { prisma } from "@/lib/prisma";
import {
  AbotDraftError,
  type DraftFallbackReason,
  fetchNewsLessonDraftFromAbot,
} from "@/lib/provenance/lesson-draft";
import { findH2 } from "@/lib/provenance/lesson-merge";
import { DraftLessonRequestSchema, type DraftResult } from "@/lib/provenance/schemas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export interface DraftLessonApiResponse {
  mode: "draft" | "raw";
  draft?: DraftResult;
  reason?: DraftFallbackReason;
  lessonContent: string;
  lessonUpdatedAt: string | null;
}

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = DraftLessonRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const body = parsed.data;

  try {
    let lessonContent = "";
    let lessonUpdatedAt: string | null = null;
    let topicTitle = body.newTopicTitle?.trim() || body.roadmapSlug?.trim() || "Roadmap";
    let sectionName: string | null = body.section ?? null;
    let lessonTitle = body.title;

    if (body.mode === "append_to_lesson") {
      const lesson = await prisma.roadmapItem.findUnique({
        where: { id: body.lessonId! },
        select: {
          id: true,
          title: true,
          section: true,
          content: true,
          updatedAt: true,
          roadmap: { select: { title: true, slug: true } },
        },
      });
      if (!lesson) {
        return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
      }
      lessonContent = lesson.content ?? "";
      lessonUpdatedAt = lesson.updatedAt.toISOString();
      topicTitle = lesson.roadmap.title || lesson.roadmap.slug;
      sectionName = lesson.section ?? null;
      lessonTitle = lesson.title;
    }

    const newsItemIds = Array.from(new Set(body.statements.map((s) => s.newsItemId)));
    const newsRows = await prisma.newsItem.findMany({
      where: { id: { in: newsItemIds } },
      select: { id: true, title: true },
    });
    const titleById = new Map(newsRows.map((row) => [row.id, row.title]));

    const isCbotReadonly = process.env.CBOT_READONLY_MODE !== "false";
    const baseUrl = process.env.RAG_SERVICE_URL;
    const internalKey = process.env.RAG_INTERNAL_KEY;
    if (isCbotReadonly || !baseUrl || !internalKey) {
      const fallback: DraftLessonApiResponse = {
        mode: "raw",
        reason: "unavailable",
        lessonContent,
        lessonUpdatedAt,
      };
      return NextResponse.json(fallback, { status: 200 });
    }

    try {
      const draft = await fetchNewsLessonDraftFromAbot(
        {
          mode: body.mode,
          topic: topicTitle,
          section: sectionName,
          lessonTitle,
          lessonContent,
          statements: body.statements.map((s) => ({
            id: s.id,
            text: s.text,
            sourceTitle: titleById.get(s.newsItemId) ?? "",
          })),
        },
        { baseUrl, internalKey }
      );

      const normalizedDraft: DraftResult = {
        ...draft,
        sections: draft.sections.map((sec) => {
          if (
            (sec.placement === "existing_h2" || sec.placement === "replace_h2") &&
            !findH2(lessonContent, sec.heading)
          ) {
            return { ...sec, placement: "new_h2" as const };
          }
          return sec;
        }),
      };

      const okRes: DraftLessonApiResponse = {
        mode: "draft",
        draft: normalizedDraft,
        lessonContent,
        lessonUpdatedAt,
      };
      return NextResponse.json(okRes, { status: 200 });
    } catch (err) {
      const reason: DraftFallbackReason =
        err instanceof AbotDraftError ? err.reason : "unavailable";
      const fallback: DraftLessonApiResponse = {
        mode: "raw",
        reason,
        lessonContent,
        lessonUpdatedAt,
      };
      return NextResponse.json(fallback, { status: 200 });
    }
  } catch (error) {
    console.error("[API POST /api/news/draft-lesson] Error:", error);
    return NextResponse.json({ error: "Failed to prepare lesson draft" }, { status: 500 });
  }
}
