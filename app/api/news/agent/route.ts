import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { agentCommand } from "@/packages/cgent-mcp/src/news-contract";
import { processAgentNews } from "@/lib/news/agent";
import { NewsConflict } from "@/lib/news/lifecycle";

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;
  const parsed = agentCommand.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      { error: "Dữ liệu phân tích không hợp lệ.", issues: parsed.error.issues },
      { status: 400 }
    );
  try {
    return NextResponse.json(await processAgentNews(parsed.data), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (
      error instanceof NewsConflict ||
      (error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025")
    ) {
      return NextResponse.json(
        {
          error:
            error instanceof NewsConflict
              ? error.message
              : "Đọc lại bài trước khi ghi.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Không thể xử lý bài." },
      { status: 500 }
    );
  }
}
