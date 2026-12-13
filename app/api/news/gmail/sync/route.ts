import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { syncGmailNewslettersToNews } from "@/lib/news/gmail-newsletter-sync";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

const GmailNewsletterSyncSchema = z
  .object({
    maxItems: z.number().int().min(1).max(10).optional().default(5),
  })
  .strict();

// POST /api/news/gmail/sync — Owner-only opt-in sync from Gmail newsletters to `/news` Inbox (0 LLM).
export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const rawBody = await req.json().catch(() => ({}));
  const parsed = GmailNewsletterSyncSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Tham số đồng bộ Gmail Newsletter không hợp lệ." },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const result = await syncGmailNewslettersToNews({
      maxItems: parsed.data.maxItems,
    });
    return NextResponse.json(result, { status: 200, headers: NO_STORE });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Không thể đồng bộ Gmail Newsletter.";
    return NextResponse.json({ error: message }, { status: 400, headers: NO_STORE });
  }
}
