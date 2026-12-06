import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const writeAccess = vi.hoisted(() => ({ requireWriteAccess: vi.fn() }));
vi.mock("@/lib/auth/write-access", () => writeAccess);

import { prisma } from "@/lib/prisma";
import { prepareBatchStatementDrafts } from "@/lib/provenance/statement-dedupe";
import { loadPublicNewsItem } from "@/lib/publication/news-item-adapter";
import { PATCH as analyzePatch, POST as analyzePost } from "@/app/api/news/[id]/analyze/route";
import { POST as claimPost } from "@/app/api/news/jobs/claim/route";
import { POST as completePost } from "@/app/api/news/jobs/[id]/complete/route";

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

async function cleanTables() {
  await prisma.newsItemAnalysis.deleteMany();
  await prisma.ingestJob.deleteMany();
  await prisma.publication.deleteMany();
  await prisma.newsItem.deleteMany();
}

describe("POST & PATCH /api/news/[id]/analyze (non-destructive multi-version analyses)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    await cleanTables();
  });

  afterAll(async () => {
    await cleanTables();
    await prisma.$disconnect();
  });

  it("enforces write access and validates request bodies", async () => {
    writeAccess.requireWriteAccess.mockResolvedValueOnce(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );
    const denied = await analyzePost(
      new NextRequest("http://localhost/api/news/x/analyze", { method: "POST" }),
      idContext("x")
    );
    expect(denied.status).toBe(401);

    const badPass = await analyzePost(
      new NextRequest("http://localhost/api/news/x/analyze", {
        method: "POST",
        body: JSON.stringify({ passType: "invalid" }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext("x")
    );
    expect(badPass.status).toBe(400);

    const missingPatch = await analyzePatch(
      new NextRequest("http://localhost/api/news/missing/analyze", {
        method: "PATCH",
        body: JSON.stringify({ activeAnalysisId: "run-1" }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext("missing")
    );
    expect(missingPatch.status).toBe(404);
  });

  it("preserves legacy summary, appends hybrid + preset runs, switches active run, and merges statements for Lesson", async () => {
    const item = await prisma.newsItem.create({
      data: {
        sourceUrl: "https://www.tiktok.com/@dev/video/987654321",
        canonicalUrl: "https://tiktok.com/@dev/video/987654321",
        domain: "tiktok.com",
        platform: "tiktok",
        origin: "manual",
        title: "Bản mặc định từ Caption",
        tldr: "Tóm tắt mặc định lấy từ mô tả ngắn của video TikTok.",
        takeaways: JSON.stringify([
          "Turbopack giảm thời gian khởi động dev server trên dự án monorepo lớn.",
        ]),
        extractionMethod: "description",
        feedFallbackText: "Mô tả ngắn của video về Turbopack và caching.",
        tags: JSON.stringify(["tip", "nextjs"]),
        ingestStatus: "ready",
        reviewStatus: "published",
      },
    });

    // 1. Trigger a hybrid (Whisper + Vision) pass
    const hybridTrigger = await analyzePost(
      new NextRequest(`http://localhost/api/news/${item.id}/analyze`, {
        method: "POST",
        body: JSON.stringify({ passType: "hybrid" }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(item.id)
    );
    expect(hybridTrigger.status).toBe(202);

    const claim1 = await claimPost(
      new NextRequest("http://localhost/api/news/jobs/claim", {
        method: "POST",
        body: JSON.stringify({ supportedKinds: ["process", "summarize"] }),
        headers: { "Content-Type": "application/json" },
      })
    );
    const job1 = (await claim1.json()).job;
    expect(job1.analysisPass).toBe("hybrid");
    expect(job1.forceDeep).toBe(true);

    const complete1 = await completePost(
      new NextRequest(`http://localhost/api/news/jobs/${job1.jobId}/complete`, {
        method: "POST",
        body: JSON.stringify({
          outcome: "ready",
          attempt: job1.attempts,
          extractionMethod: "hybrid",
          signals: {
            caption: "Mô tả ngắn của video",
            whisperTranscript: "Giải thích cơ chế persistent caching của Turbopack.",
            visionSlides: "Slide 1: experimental.turbopackPersistentCaching = true giảm 65% cold build",
          },
          summary: {
            title: "Cấu hình Persistent Caching trên Turbopack",
            tldr: "Kết hợp lời giảng và slide cho thấy flag persistent caching giảm 65% thời gian build.",
            takeaways: [
              "Turbopack giảm thời gian khởi động dev server trên dự án monorepo lớn nhờ đồ thị incremental.",
              "Bật **turbopackPersistentCaching** trong next.config.ts giúp giảm 65% thời gian cold build.",
            ],
            tags: ["tutorial", "turbopack"],
            language: "vi",
            caveats: ["Tính năng persistent caching yêu cầu ổ đĩa local tốc độ cao."],
          },
        }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(job1.jobId)
    );
    expect(complete1.status).toBe(200);
    const afterHybrid = (await complete1.json()).item;

    // Pre-existing summary was snapshotted AND hybrid run was appended!
    expect(afterHybrid.analyses).toHaveLength(2);
    expect(afterHybrid.analyses[0].passType).toBe("default");
    expect(afterHybrid.analyses[0].isActive).toBe(false);
    expect(afterHybrid.analyses[1].passType).toBe("hybrid");
    expect(afterHybrid.analyses[1].isActive).toBe(true);
    expect(afterHybrid.extractionMethod).toBe("hybrid");

    // 2. Trigger an actionable preset pass (non-destructive)
    const presetTrigger = await analyzePost(
      new NextRequest(`http://localhost/api/news/${item.id}/analyze`, {
        method: "POST",
        body: JSON.stringify({ passType: "preset", preset: "actionable" }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(item.id)
    );
    expect(presetTrigger.status).toBe(202);

    const claim2 = await claimPost(
      new NextRequest("http://localhost/api/news/jobs/claim", {
        method: "POST",
        body: JSON.stringify({ supportedKinds: ["process", "summarize"] }),
        headers: { "Content-Type": "application/json" },
      })
    );
    const job2 = (await claim2.json()).job;
    expect(job2.analysisPass).toBe("preset");
    expect(job2.preset).toBe("actionable");

    const complete2 = await completePost(
      new NextRequest(`http://localhost/api/news/jobs/${job2.jobId}/complete`, {
        method: "POST",
        body: JSON.stringify({
          outcome: "ready",
          attempt: job2.attempts,
          extractionMethod: "hybrid",
          summary: {
            title: "Checklist bật Turbopack Persistent Caching",
            tldr: "Các bước bật cache đĩa cho Turbopack trên Next.js 16.",
            takeaways: [
              "Chạy lệnh `next dev --turbo` kèm cấu hình cache thư mục `.next/cache` trên CI.",
            ],
            tags: ["tip", "turbopack"],
            language: "vi",
            codeOrCommands: [
              { label: "next.config.ts", language: "ts", code: "experimental: { turbopackPersistentCaching: true }" },
            ],
          },
        }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(job2.jobId)
    );
    expect(complete2.status).toBe(200);
    const afterPreset = (await complete2.json()).item;
    expect(afterPreset.analyses).toHaveLength(3);

    // 3. Multi-version statement dedupe merges unique takeaways + caveats from all 3 runs!
    const { draftsByItemId } = prepareBatchStatementDrafts([afterPreset], {});
    const mergedDrafts = draftsByItemId[item.id];
    expect(mergedDrafts.length).toBe(4); // 1 actionable + 2 hybrid (richer monorepo replaces short default!) + 1 caveat
    expect(mergedDrafts.some((d) => d.text.includes("65% thời gian cold build"))).toBe(true);
    expect(mergedDrafts.some((d) => d.kind === "caveat" && d.analysisLabel === "Tổng hợp (Hybrid)")).toBe(true);

    // 4. Switch active analysis back to the hybrid run via PATCH
    const hybridRunId = afterPreset.analyses[1].id;
    const patchRes = await analyzePatch(
      new NextRequest(`http://localhost/api/news/${item.id}/analyze`, {
        method: "PATCH",
        body: JSON.stringify({ activeAnalysisId: hybridRunId }),
        headers: { "Content-Type": "application/json" },
      }),
      idContext(item.id)
    );
    expect(patchRes.status).toBe(200);
    const switchedItem = (await patchRes.json()).item;
    expect(switchedItem.title).toBe("Cấu hình Persistent Caching trên Turbopack");
    expect(switchedItem.analyses.find((r: { id: string }) => r.id === hybridRunId).isActive).toBe(true);

    // 5. Public publication adapter (/p/<token>) only exposes the active summary and never leaks `analyses`
    const publicView = await loadPublicNewsItem(item.id);
    expect(publicView).not.toBeNull();
    expect(publicView?.title).toBe("Cấu hình Persistent Caching trên Turbopack");
    expect("analyses" in (publicView as unknown as Record<string, unknown>)).toBe(false);
  });
});
