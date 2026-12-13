import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { loadOwnerActionSignals } from "@/lib/roadmap/owner-signals";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const SignalsQuerySchema = z.object({
  topicSlug: z.string().trim().max(128).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
  includeEdges: z.enum(["true", "false"]).optional(),
});

// GET /api/v1/roadmaps/signals — Owner-only action signals (contradicts, prerequisiteIds, news queues, due reviews, stale learning)
export async function GET(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const sp = req.nextUrl.searchParams;
  const parsed = SignalsQuerySchema.safeParse({
    topicSlug: sp.get("topicSlug") || undefined,
    limit: sp.get("limit") || undefined,
    includeEdges: sp.get("includeEdges") || undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Tham số truy vấn không hợp lệ." },
      { status: 400 }
    );
  }

  try {
    const signals = await loadOwnerActionSignals({
      topicSlug: parsed.data.topicSlug,
      limit: parsed.data.limit,
      includeEdges: parsed.data.includeEdges === "true",
    });
    return NextResponse.json(signals, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[API GET /api/v1/roadmaps/signals] Error:", error);
    return NextResponse.json(
      { error: "Không thể tải tín hiệu hành động." },
      { status: 500 }
    );
  }
}
