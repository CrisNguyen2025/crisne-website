import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { prisma } from "@/lib/prisma";
import {
  practiceHash,
  practiceSource,
  matchesSource,
} from "@/lib/roadmap/practice.server";
import { savePracticeInput } from "@/packages/cgent-mcp/src/practice-contract";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const select = {
  title: true,
  content: true,
  practiceSet: { select: { revision: true, sourceHash: true, payload: true } },
} as const;
function reply(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function GET(req: NextRequest, context: Context) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;
  const { id } = await context.params;
  const lesson = await prisma.roadmapItem.findUnique({ where: { id }, select });
  if (!lesson) return reply({ error: "Không tìm thấy bài." }, 404);
  const sourceHash = practiceHash(lesson);
  const set = lesson.practiceSet;
  return reply({
    lessonId: id,
    title: lesson.title,
    sourceHash,
    revision: set?.revision ?? 0,
    ...practiceSource(lesson),
    current: set?.sourceHash === sourceHash ? JSON.parse(set.payload) : null,
  });
}

export async function PUT(req: NextRequest, context: Context) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;
  const input = savePracticeInput.safeParse(await req.json().catch(() => null));
  if (!input.success)
    return reply({ error: "Bộ câu hỏi hoặc xác nhận không hợp lệ." }, 400);
  const { id } = await context.params;
  const { questions, schemaVersion, expectedRevision, sourceHash } = input.data;
  const payload = JSON.stringify({ schemaVersion, questions });
  try {
    return await prisma.$transaction(async (tx) => {
      const lesson = await tx.roadmapItem.findUnique({ where: { id }, select });
      if (!lesson) return reply({ error: "Không tìm thấy bài." }, 404);
      if (sourceHash !== practiceHash(lesson))
        return reply({ error: "Nội dung đã đổi. Đọc lại Lesson." }, 409);
      if (!matchesSource(questions, lesson))
        return reply({ error: "Kiểm tra đáp án, lý do và đoạn nguồn." }, 422);
      const current = lesson.practiceSet;
      if (current?.sourceHash === sourceHash && current.payload === payload)
        return reply({ revision: current.revision, changed: false });
      if ((current?.revision ?? 0) !== expectedRevision)
        return reply({ error: "Bộ câu đã thay đổi." }, 409);
      const data = { payload, sourceHash, revision: expectedRevision + 1 };
      if (current) {
        await tx.lessonPracticeSet.update({
          where: { lessonId: id, revision: expectedRevision },
          data,
        });
      } else {
        await tx.lessonPracticeSet.create({ data: { ...data, lessonId: id } });
      }
      return reply({ revision: data.revision, changed: true });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["P2002", "P2025", "P2034"].includes(String(error.code))
    )
      return reply({ error: "Đọc lại phiên bản mới." }, 409);
    return reply({ error: "Không lưu được bộ câu hỏi." }, 500);
  }
}
