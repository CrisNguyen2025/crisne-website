/**
 * Migrate Turso / local SQLite for NewsItem lifecycle fields (`dismissedAt`, `archivedAt`,
 * `compactSummary`) and `NewsDismissedTombstone`:
 *
 *   yarn db:news-process            # dry-run on Turso if configured
 *   yarn db:news-process --local    # dry-run on prisma/dev.db
 *   yarn db:news-process --apply    # apply DDL and backfill dismissedAt after reviewing dry-run
 */
import * as fs from "fs";
import * as path from "path";
import { createClient, type Client } from "@libsql/client";

const envPath = path.join(__dirname, "../.env.local");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const apply = process.argv.includes("--apply");
const local = process.argv.includes("--local");

const DDL_COLUMNS: { column: string; sql: string }[] = [
  { column: "dismissedAt", sql: `ALTER TABLE "NewsItem" ADD COLUMN "dismissedAt" DATETIME` },
  { column: "archivedAt", sql: `ALTER TABLE "NewsItem" ADD COLUMN "archivedAt" DATETIME` },
  { column: "compactSummary", sql: `ALTER TABLE "NewsItem" ADD COLUMN "compactSummary" TEXT` },
];

const DDL_INDEXES = [
  `CREATE INDEX IF NOT EXISTS "NewsItem_reviewStatus_dismissedAt_idx" ON "NewsItem"("reviewStatus", "dismissedAt")`,
  `CREATE INDEX IF NOT EXISTS "NewsItem_isSaved_archivedAt_createdAt_idx" ON "NewsItem"("isSaved", "archivedAt", "createdAt")`,
];

const TOMBSTONE_DDL = [
  `CREATE TABLE IF NOT EXISTS "NewsDismissedTombstone" (
    "canonicalUrl" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "NewsDismissedTombstone_expiresAt_idx" ON "NewsDismissedTombstone"("expiresAt")`,
];

function connect(): { client: Client; target: string } {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!local && url && authToken) {
    return { client: createClient({ url, authToken }), target: "turso" };
  }
  const file = path.join(__dirname, "../prisma/dev.db");
  return { client: createClient({ url: `file:${file}` }), target: "prisma/dev.db" };
}

async function main() {
  const { client, target } = connect();
  console.log(`target: ${target}${apply ? "  (APPLY)" : "  (dry-run)"}`);

  const tables = new Set(
    (await client.execute(`SELECT name FROM sqlite_master WHERE type='table'`)).rows.map((r) =>
      String(r.name)
    )
  );
  if (!tables.has("NewsItem")) {
    console.log("NewsItem table does not exist yet; run `yarn db:turso:init` first.");
    return;
  }

  const existingCols = new Set(
    (await client.execute(`PRAGMA table_info("NewsItem")`)).rows.map((r) => String(r.name))
  );
  const pendingCols = DDL_COLUMNS.filter((c) => !existingCols.has(c.column));
  const needsTombstone = !tables.has("NewsDismissedTombstone");

  for (const col of DDL_COLUMNS) {
    console.log(
      `  NewsItem.${col.column}: ${existingCols.has(col.column) ? "already there" : "will be added"}`
    );
  }
  console.log(
    `  NewsDismissedTombstone: ${needsTombstone ? "will be created" : "already there"}`
  );

  const dismissedAtClause = existingCols.has("dismissedAt") ? ' AND "dismissedAt" IS NULL' : "";
  const backfillPreview = await client.execute(
    `SELECT COUNT(*) AS cnt FROM "NewsItem" WHERE "reviewStatus" = 'dismissed'${dismissedAtClause}`
  );
  const backfillCount = Number(backfillPreview.rows[0]?.cnt ?? 0);
  console.log(`  dismissedAt backfill rows: ${backfillCount}`);

  if (pendingCols.length === 0 && !needsTombstone && backfillCount === 0) {
    console.log("\nSchema already up to date.");
    return;
  }
  if (!apply) {
    console.log("\nDry-run only. Re-run with --apply after reviewing.");
    return;
  }

  const statements = [
    ...pendingCols.map((c) => c.sql),
    ...DDL_INDEXES,
    ...TOMBSTONE_DDL,
  ];
  if (statements.length > 0) {
    await client.batch(statements, "write");
  }
  if (backfillCount > 0) {
    await client.execute(
      `UPDATE "NewsItem" SET "dismissedAt" = "updatedAt" WHERE "reviewStatus" = 'dismissed' AND "dismissedAt" IS NULL`
    );
  }
  console.log(`Applied ${statements.length} DDL statement(s) and backfilled ${backfillCount} row(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
