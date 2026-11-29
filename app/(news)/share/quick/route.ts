import { NextRequest, NextResponse } from "next/server";
import { SHARE_PATH } from "@/lib/news/paths";

export const dynamic = "force-dynamic";

const SHARE_FIELDS = ["url", "title", "text"] as const;

/**
 * Fallback for the PWA share_target POST when `public/sw.js` is not controlling the page yet
 * (first launch after install or after the worker was evicted). Hands the fields to the GET `/share`
 * page, which checks Owner access and saves the link. 303 turns the POST into a GET.
 */
export async function POST(req: NextRequest) {
  const qs = new URLSearchParams();
  try {
    const form = await req.formData();
    for (const field of SHARE_FIELDS) {
      const value = form.get(field);
      if (typeof value === "string" && value.trim()) qs.set(field, value);
    }
  } catch {
    // Malformed body: /share shows its "no URL found" state
  }
  const query = qs.toString();
  return NextResponse.redirect(new URL(query ? `${SHARE_PATH}?${query}` : SHARE_PATH, req.nextUrl.origin), 303);
}

export function GET(req: NextRequest) {
  return NextResponse.redirect(new URL(SHARE_PATH, req.nextUrl.origin), 303);
}
