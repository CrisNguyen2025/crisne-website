import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { POST as resummarizePost } from "@/app/api/news/[id]/resummarize/route";
import { POST as claimPost } from "@/app/api/news/jobs/claim/route";
import { POST as completePost } from "@/app/api/news/jobs/[id]/complete/route";

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

async function cleanTables() {
  await prisma.ingestJob.deleteMany();
  await prisma.newsItem.deleteMany();
}

describe("POST /api/news/[id]/resummarize & summaryMeta persistence", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await cleanTables();
  });

  afterAll(async () => {
    await cleanTables();
    await prisma.$disconnect();
  });

  it("enforces write access and validates preset/JSON body", async () => {
    writeAccess.requireWriteAccess.mockResolvedValueOnce(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );
    const denied = await resummarizePost(
      new NextRequest("http://localhost/api/news/x/resummarize", { method: "POST" }),
      idContext("x")
    );
    expect(denied.status).toBe(401);

    const badJson = await resummarizePost(
      new NextRequest("http://localhost/api/news/x/resummarize", {
        method: "POST",
        body: "{bad",
      }),
      idContext("x")
    );
    expect(badJson.status).toBe(400);

    const badPreset = await resummarizePost(
      new NextRequest("http://localhost/api/news/x/resummarize", {
        method: "POST",
        body: JSON.stringify({ preset: "unknown_preset" }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext("x")
    );
    expect(badPreset.status).toBe(400);

    const missing = await resummarizePost(
      new NextRequest("http://localhost/api/news/missing/resummarize", {
        method: "POST",
        body: JSON.stringify({ preset: "actionable" }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext("missing")
    );
    expect(missing.status).toBe(404);
  });

  it("propagates preset and extractionMethod through claim and persists summaryMeta on complete", async () => {
    const item = await prisma.newsItem.create({
      data: {
        sourceUrl: "https://youtube.com/watch?v=dQw4w9WgXcQ",
        canonicalUrl: "https://youtube.com/watch?v=dQw4w9WgXcQ",
        domain: "youtube.com",
        platform: "youtube",
        origin: "manual",
        title: "Video AI Agents",
        extractionMethod: "captions",
        feedFallbackText: "Transcript đầy đủ về tối ưu prompt caching và tool calling.",
        tags: "[]",
        ingestStatus: "ready",
        reviewStatus: "published",
      },
    });

    const res = await resummarizePost(
      new NextRequest(`http://localhost/api/news/${item.id}/resummarize`, {
        method: "POST",
        body: JSON.stringify({ preset: "deep_technical" }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(item.id)
    );
    expect(res.status).toBe(202);

    const claimRes = await claimPost(
      new NextRequest("http://localhost/api/news/jobs/claim", {
        method: "POST",
        body: JSON.stringify({ supportedKinds: ["process", "summarize"] }),
        headers: { "Content-Type": "application/json" },
      })
    );
    const claimed = (await claimRes.json()).job;
    expect(claimed.preset).toBe("deep_technical");
    expect(claimed.extractionMethod).toBe("captions");

    const takeaway300 =
      "Prompt Caching giữ prefix ổn định để giảm chi phí token và độ trễ giữa các lượt gọi API trong agent loop dài hơi, đặc biệt hiệu quả khi tool schema không đổi qua từng bước thực thi thực tế.";
    const completeRes = await completePost(
      new NextRequest(`http://localhost/api/news/jobs/${claimed.jobId}/complete`, {
        method: "POST",
        body: JSON.stringify({
          outcome: "ready",
          attempt: claimed.attempts,
          extractionMethod: claimed.extractionMethod,
          summary: {
            title: "Tối ưu Prompt Caching cho Agent",
            tldr: "Prompt Caching giảm độ trễ và chi phí khi giữ nguyên prefix giữa các lượt gọi.",
            takeaways: [takeaway300],
            tags: ["tutorial", "prompt-caching"],
            language: "vi",
            whyItMatters: "Giảm đáng kể chi phí gọi model cho workflow nhiều bước.",
            caveats: ["Cache hit giảm nếu thay đổi thứ tự system tools."],
            codeOrCommands: [{ label: "CLI", language: "bash", code: "npx agent-eval --cache" }],
            signalLevel: "high",
          },
        }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(claimed.jobId)
    );
    expect(completeRes.status).toBe(200);
    const completeJson = await completeRes.json();
    expect(completeJson.item.summaryMeta).toEqual({
      whyItMatters: "Giảm đáng kể chi phí gọi model cho workflow nhiều bước.",
      caveats: ["Cache hit giảm nếu thay đổi thứ tự system tools."],
      codeOrCommands: [{ label: "CLI", language: "bash", code: "npx agent-eval --cache" }],
      signalLevel: "high",
      preset: "deep_technical",
    });
  });
});
