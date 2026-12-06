import { NextRequest, NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { disconnectGithubConnector } from "@/lib/connectors/github-service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    await disconnectGithubConnector();
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[API POST /api/v1/connectors/github/disconnect] Error:", error);
    return NextResponse.json(
      { error: "Chưa ngắt được kết nối GitHub Connector" },
      { status: 500 }
    );
  }
}
