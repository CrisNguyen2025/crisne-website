import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { parseJsonStringArray, parseNewsSummaryMeta } from "@/lib/news/schemas";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const AskAbotRequestSchema = z.object({
  archiveIds: z.array(z.string().min(1).max(100)).min(1).max(5).optional(),
  question: z.string().trim().min(2).max(600),
});

export interface AskAbotRelatedLessonDto {
  lessonId: string;
  lessonSlug: string;
  topicSlug: string;
  topicTitle: string;
  title: string;
  section: string | null;
}

export interface AskAbotNewsResponse {
  answer: string;
  relatedLessons: AskAbotRelatedLessonDto[];
  traceId: string | null;
}

async function archiveContext(id: string, question: string, ids: string[]) {
  if (ids[0] !== id || new Set(ids).size !== ids.length)
    return NextResponse.json({ error: "Danh sách không hợp lệ." }, { status: 400 });
  const archive = await prisma.newsItem.findMany({
    where: {
      id: { in: ids },
      archivedAt: { not: null },
      isSaved: true,
      reviewStatus: { not: "dismissed" },
      origin: { not: "gmail" },
      ingestStatus: { in: ["ready", "partial"] },
    },
    select: { id: true, title: true, tldr: true, compactSummary: true },
  });
  if (archive.length !== ids.length)
    return NextResponse.json(
      { error: "Nguồn đã thay đổi hoặc không thể gửi cho Cbot." },
      { status: 409 }
    );
  return {
    title: `Đối chiếu ${ids.length} nguồn đã lưu trữ`,
    domain: "Archive",
    tldr: ids
      .map(
        (key, index) =>
          `[${index + 1}] ${archive.find((row) => row.id === key)!.title.slice(0, 120)}`
      )
      .join("\n"),
    takeaways: ids.map((key, index) => {
      const row = archive.find((it) => it.id === key)!;
      return `[${index + 1}] ${(row.compactSummary || row.tldr || row.title).slice(0, 380)}`;
    }),
    question: `Trích nguồn bằng [số]. Phân biệt ý mới, trùng và có thể mâu thuẫn với Lesson. Nêu rõ khi thiếu căn cứ. ${question.slice(0, 490)}`,
  };
}

async function buildContext(id: string, question: string, ids?: string[]) {
  if (ids) return archiveContext(id, question, ids);
  const item = await prisma.newsItem.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      archivedAt: true,
      domain: true,
      tldr: true,
      takeaways: true,
      summaryMeta: true,
      personalNote: true,
    },
  });
  if (!item) {
    return NextResponse.json({ error: "News item not found" }, { status: 404 });
  }

  if (item.archivedAt) return archiveContext(id, question, [id]);
  const summaryMeta = parseNewsSummaryMeta(item.summaryMeta);
  return {
    title: item.title,
    domain: item.domain,
    tldr: item.tldr ?? "",
    takeaways: parseJsonStringArray(item.takeaways),
    ...(summaryMeta?.whyItMatters ? { why_it_matters: summaryMeta.whyItMatters } : {}),
    ...(summaryMeta && summaryMeta.caveats.length > 0 ? { caveats: summaryMeta.caveats } : {}),
    ...(summaryMeta && summaryMeta.codeOrCommands.length > 0
      ? { code_or_commands: summaryMeta.codeOrCommands }
      : {}),
    personal_note: item.personalNote ?? "",
    question: question,
  };
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = AskAbotRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const baseUrl = process.env.RAG_SERVICE_URL?.trim();
  const internalKey = process.env.RAG_INTERNAL_KEY?.trim();
  if (!baseUrl || !internalKey) {
    return NextResponse.json({ error: "Cbot service is not configured" }, { status: 503 });
  }

  try {
    const { id } = await context.params;
    const payloadBody = await buildContext(id, parsed.data.question, parsed.data.archiveIds);
    if (payloadBody instanceof NextResponse) return payloadBody;
    const upstreamUrl = `${baseUrl.replace(/\/$/, "")}/internal/ask-news-context`;
    const upstreamRes = await fetch(upstreamUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-key": internalKey,
      },
      body: JSON.stringify(payloadBody),
      signal: AbortSignal.timeout(30_000),
    });

    if (!upstreamRes.ok) {
      const detail = await upstreamRes.text().catch(() => "");
      return NextResponse.json(
        { error: detail || "Cbot không thể trả lời lúc này." },
        { status: upstreamRes.status === 504 ? 504 : 502 }
      );
    }

    const raw = (await upstreamRes.json()) as {
      answer?: string;
      related_lessons?: Array<{
        lesson_id?: string;
        lesson_slug?: string;
        topic_slug?: string;
        topic_title?: string;
        title?: string;
        section?: string | null;
      }>;
      trace_id?: string | null;
    };

    const payload: AskAbotNewsResponse = {
      answer: raw.answer?.trim() || "Chưa có câu trả lời từ Cbot.",
      relatedLessons: (raw.related_lessons ?? [])
        .filter((r) => r.lesson_id && r.lesson_slug && r.topic_slug && r.title)
        .map((r) => ({
          lessonId: r.lesson_id!,
          lessonSlug: r.lesson_slug!,
          topicSlug: r.topic_slug!,
          topicTitle: r.topic_title || r.topic_slug!,
          title: r.title!,
          section: r.section ?? null,
        })),
      traceId: raw.trace_id ?? null,
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[API POST /api/news/[id]/ask-abot] Error:", error);
    return NextResponse.json({ error: "Failed to query Cbot" }, { status: 500 });
  }
}
