/**
 * Lists cron News Items still waiting in the inbox (`draft`, unread, not saved or public) whose
 * `publishedAt` is older than the freshness floor, and on `--apply` moves them to `dismissed`
 * (the daily cron then purges them after 14 days and leaves a tombstone).
 *
 *   yarn db:news-stale                 # dry-run on Turso if configured
 *   yarn db:news-stale --local         # dry-run on the local database
 *   yarn db:news-stale --days 30       # other age threshold (default 14)
 *   yarn db:news-stale --apply         # dismiss after reviewing the dry-run
 */
import * as fs from "fs";
import * as path from "path";
import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";
import { createClient } from "@libsql/client";

const envPath = path.join(__dirname, "../.env.local");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const DEFAULT_MAX_AGE_DAYS = 14;
const apply = process.argv.includes("--apply");
const local = process.argv.includes("--local");

function readMaxAgeDays(): number {
  const index = process.argv.indexOf("--days");
  if (index === -1) return DEFAULT_MAX_AGE_DAYS;
  const days = Number(process.argv[index + 1]);
  if (!Number.isInteger(days) || days < 1) {
    throw new Error("--days phải là số nguyên ≥ 1");
  }
  return days;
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

async function main() {
  const maxAgeDays = readMaxAgeDays();
  const { prisma, target } = connect();
  const cutoff = new Date(Date.now() - maxAgeDays * 86_400_000);
  console.log(`target: ${target}${apply ? "  (APPLY)" : "  (dry-run)"} · publishedAt < ${cutoff.toISOString()}`);

  const where = {
    origin: "cron",
    reviewStatus: "draft",
    readState: "unread",
    isSaved: false,
    isPublic: false,
    publishedAt: { lt: cutoff },
  };

  try {
    const stale = await prisma.newsItem.findMany({
      where,
      orderBy: { publishedAt: "asc" },
      select: { id: true, title: true, publishedAt: true, source: { select: { name: true } } },
    });
    for (const item of stale) {
      const published = item.publishedAt?.toISOString().slice(0, 10) ?? "?";
      console.log(`  ${published}  [${item.source?.name ?? "—"}]  ${item.title.slice(0, 90)}`);
    }
    console.log(`\n${stale.length} item(s) match.`);

    if (stale.length === 0) return;
    if (!apply) {
      console.log("Dry-run only. Re-run with --apply after reviewing.");
      return;
    }

    const now = new Date();
    const res = await prisma.newsItem.updateMany({
      where: { ...where, id: { in: stale.map((item) => item.id) } },
      data: { reviewStatus: "dismissed", dismissedAt: now },
    });
    console.log(`Dismissed ${res.count} item(s).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
