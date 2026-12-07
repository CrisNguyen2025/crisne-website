/**
 * Suggests and backfills `defaultTopicSlug` on existing `NewsSource` rows using Topic catalog,
 * recent NewsItem titles/tags, and historical `KnowledgeProvenance` integrations.
 *
 *   yarn db:news-source-topics                     # dry-run on Turso if configured
 *   yarn db:news-source-topics --local             # dry-run on local SQLite DB
 *   yarn db:news-source-topics --skip openai.com   # keep specific source(s) unchanged
 *   yarn db:news-source-topics --overwrite         # recompute even if defaultTopicSlug is set
 *   yarn db:news-source-topics --apply             # write updates after reviewing dry-run
 */
import * as fs from "fs";
import * as path from "path";
import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";
import { createClient } from "@libsql/client";
import { planExistingSourcesTopicBackfill } from "../lib/news/topic-suggestion.server";

const envPath = path.join(__dirname, "../.env.local");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const apply = process.argv.includes("--apply");
const local = process.argv.includes("--local");
const overwrite = process.argv.includes("--overwrite");

function readSkipTargets(): Set<string> {
  const out = new Set<string>();
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === "--skip" && process.argv[i + 1]) {
      for (const part of process.argv[i + 1].split(",")) {
        const trimmed = part.trim().toLowerCase();
        if (trimmed) out.add(trimmed);
      }
      i++;
    }
  }
  return out;
}

function connect(): { prisma: PrismaClient; target: string } {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!local && url && authToken) {
    const adapter = new PrismaLibSQL(createClient({ url, authToken }));
    return { prisma: new PrismaClient({ adapter }), target: "turso" };
  }
  return { prisma: new PrismaClient(), target: "local" };
}

function formatTopicRef(slug: string | null): string {
  return slug ? `#${slug}` : "(tự do)";
}

function printBackfillPlan(
  plan: Awaited<ReturnType<typeof planExistingSourcesTopicBackfill>>
) {
  for (const entry of plan) {
    const current = formatTopicRef(entry.currentTopicSlug);
    const next = formatTopicRef(entry.recommendedTopicSlug);
    const actionLabel = entry.willUpdate ? "UPDATE" : "KEEP  ";
    const topReason = entry.suggestedTopics[0]?.reason ?? entry.skipReason ?? "—";
    console.log(
      `  [${actionLabel}] ${entry.name} (${entry.domain})  ${current} -> ${next}  · ${topReason}`
    );
  }
}

function isLocalSchemaDriftError(err: unknown): boolean {
  if (!local || !err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  return code === "P2021" || code === "P2022";
}

async function main() {
  const skipTargets = readSkipTargets();
  const { prisma, target } = connect();
  const modeLabel = apply ? "  (APPLY)" : "  (dry-run)";
  const overwriteLabel = overwrite ? " · --overwrite" : "";
  console.log(`target: ${target}${modeLabel}${overwriteLabel}`);

  try {
    const plan = await planExistingSourcesTopicBackfill(prisma, {
      overwrite,
      skipTargets,
    });
    if (plan.length === 0) {
      console.log("Không có NewsSource nào trong database.");
      return;
    }

    printBackfillPlan(plan);
    const updates = plan.filter((entry) => entry.willUpdate && entry.recommendedTopicSlug);
    console.log(`\n${updates.length}/${plan.length} nguồn cần cập nhật defaultTopicSlug.`);

    if (updates.length === 0 || !apply) {
      if (updates.length > 0) {
        console.log("Dry-run only. Chạy lại kèm --apply để ghi vào database.");
      }
      return;
    }

    for (const entry of updates) {
      await prisma.newsSource.update({
        where: { id: entry.sourceId },
        data: { defaultTopicSlug: entry.recommendedTopicSlug },
      });
    }
    console.log(`Đã cập nhật ${updates.length} nguồn.`);
  } catch (err) {
    if (isLocalSchemaDriftError(err)) {
      console.log(
        "Database local chưa đồng bộ schema mới (chạy 'yarn db:push' trước hoặc bỏ '--local' để chạy trên Turso)."
      );
      return;
    }
    throw err;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
