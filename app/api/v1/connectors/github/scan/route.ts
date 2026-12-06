import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import {
  GithubConnectorStateError,
  scanGithubTechstack,
} from "@/lib/connectors/github-service";
import { GithubScanSchema } from "@/lib/connectors/schemas";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const rawBody = await req.json().catch(() => ({}));
  const parsed = GithubScanSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Tham số quét GitHub không hợp lệ", issues: parsed.error.issues },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const result = await scanGithubTechstack(parsed.data.repos);
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GithubConnectorStateError) {
      const statusMap = {
        GITHUB_NOT_CONNECTED: 404,
        GITHUB_TOKEN_INVALID: 401,
        GITHUB_NO_REPOS: 400,
        GITHUB_CONFIG_MISSING: 503,
      } as const;
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: statusMap[error.code], headers: NO_STORE }
      );
    }
    console.error("[API POST /api/v1/connectors/github/scan] Error:", error);
    return NextResponse.json(
      { error: "Chưa quét được manifest từ GitHub Connector" },
      { status: 500, headers: NO_STORE }
    );
  }
}
