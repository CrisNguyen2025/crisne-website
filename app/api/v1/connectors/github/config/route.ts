import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { GithubAuthError } from "@/lib/connectors/github-client";
import {
  GithubConnectorStateError,
  upsertGithubConnectorConfig,
} from "@/lib/connectors/github-service";
import { GithubConfigSchema } from "@/lib/connectors/schemas";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function PATCH(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  const rawBody = await req.json().catch(() => null);
  const parsed = GithubConfigSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Cấu hình GitHub Connector không hợp lệ", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const updated = await upsertGithubConnectorConfig(parsed.data);
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof GithubAuthError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 401 });
    }
    if (error instanceof GithubConnectorStateError) {
      const status = error.code === "GITHUB_CONFIG_MISSING" ? 503 : 400;
      return NextResponse.json({ error: error.message, code: error.code }, { status });
    }
    console.error("[API PATCH /api/v1/connectors/github/config] Error:", error);
    return NextResponse.json(
      { error: "Chưa lưu được cấu hình GitHub Connector" },
      { status: 500 }
    );
  }
}
