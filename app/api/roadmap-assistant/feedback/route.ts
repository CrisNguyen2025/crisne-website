import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireWriteAccess } from "@/lib/auth/write-access";
import {
  addToReviewQueue,
  createFeedbackScore,
  deleteFeedbackScore,
} from "@/lib/ai/langfuse";
import { maskPII } from "@/lib/ai/pii-mask";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

const CbotFeedbackSchema = z.object({
  traceId: z.string().regex(/^[0-9a-f]{32}$/, "Invalid traceId format."),
  value: z.union([z.literal(0), z.literal(1), z.null()]),
  reason: z.string().max(100).optional(),
  comment: z.string().max(500).optional(),
});

// POST /api/roadmap-assistant/feedback — Owner-only 1-tap 👍/👎 feedback on Cbot answers.
// Strictly separated from Cris AI's public `/api/chat/feedback` endpoint (AGENTS.md).
export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const rateLimit = checkRateLimit(req, {
    key: "cbot-feedback",
    limit: 60,
    windowMs: 5 * 60_000,
  });
  if (!rateLimit.isAllowed) {
    return new NextResponse(null, {
      status: 429,
      headers: {
        ...NO_STORE,
        "Retry-After": String(rateLimit.retryAfterSeconds),
      },
    });
  }

  try {
    const rawBody = await req.json().catch(() => null);
    const parsed = CbotFeedbackSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu đánh giá không hợp lệ." },
        { status: 400, headers: NO_STORE }
      );
    }

    const { traceId, value, reason, comment } = parsed.data;
    if (value === null) {
      await deleteFeedbackScore(traceId);
      return new NextResponse(null, { status: 204, headers: NO_STORE });
    }

    const detail = {
      reason: reason?.trim() ? maskPII(reason.trim()) : undefined,
      comment: comment?.trim() ? maskPII(comment.trim()) : undefined,
      source: "roadmap-assistant",
    };
    await createFeedbackScore(traceId, value, detail);
    if (value === 0) {
      await addToReviewQueue(traceId);
    }

    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    console.error("[API POST /api/roadmap-assistant/feedback] Error:", error);
    return NextResponse.json(
      { error: "Không thể gửi phản hồi." },
      { status: 500, headers: NO_STORE }
    );
  }
}
