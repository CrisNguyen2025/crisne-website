/**
 * Migrate Turso / local SQLite for News Upgrade v2 (Search, RSS Tier 2, Private R2 Snapshot,
 * Entity Dedupe, Split Job Kind, and Lesson Publication FK):
 *
 *   yarn db:news-upgrade-v2            # dry-run on Turso if configured
 *   yarn db:news-upgrade-v2 --local    # dry-run on prisma/dev.db
 *   yarn db:news-upgrade-v2 --apply    # apply DDL after reviewing dry-run
 */
import * as fs from "fs";
import * as path from "path";
import { createClient, type Client } from "@libsql/client";

const envPath = path.join(__dirname, "../.env.local");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const apply = process.argv.includes("--apply");
const local = process.argv.includes("--local");

interface TableColumnMigration {
  table: string;
  column: string;
  sql: string;
}

const COLUMN_MIGRATIONS: TableColumnMigration[] = [
  {
    table: "NewsSource",
    column: "allowExternalLinks",
    sql: `ALTER TABLE "NewsSource" ADD COLUMN "allowExternalLinks" BOOLEAN NOT NULL DEFAULT false`,
  },
  {
    table: "NewsSource",
    column: "consecutiveFailures",
    sql: `ALTER TABLE "NewsSource" ADD COLUMN "consecutiveFailures" INTEGER NOT NULL DEFAULT 0`,
  },
  {
    table: "NewsSource",
    column: "lastSuccessAt",
    sql: `ALTER TABLE "NewsSource" ADD COLUMN "lastSuccessAt" DATETIME`,
  },
  {
    table: "NewsSource",
    column: "nextFetchAt",
    sql: `ALTER TABLE "NewsSource" ADD COLUMN "nextFetchAt" DATETIME`,
  },
  {
    table: "NewsSource",
    column: "defaultTopicSlug",
    sql: `ALTER TABLE "NewsSource" ADD COLUMN "defaultTopicSlug" TEXT`,
  },
  {
    table: "NewsItem",
    column: "canonicalEntityKey",
    sql: `ALTER TABLE "NewsItem" ADD COLUMN "canonicalEntityKey" TEXT`,
  },
  {
    table: "NewsItem",
    column: "searchText",
    sql: `ALTER TABLE "NewsItem" ADD COLUMN "searchText" TEXT`,
  },
  {
    table: "NewsItem",
    column: "feedFallbackText",
    sql: `ALTER TABLE "NewsItem" ADD COLUMN "feedFallbackText" TEXT`,
  },
  {
    table: "NewsItem",
    column: "extractedTextR2Key",
    sql: `ALTER TABLE "NewsItem" ADD COLUMN "extractedTextR2Key" TEXT`,
  },
  {
    table: "IngestJob",
    column: "kind",
    sql: `ALTER TABLE "IngestJob" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'full'`,
  },
  {
    table: "Publication",
    column: "roadmapItemId",
    sql: `ALTER TABLE "Publication" ADD COLUMN "roadmapItemId" TEXT REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  },
];

const INDEX_MIGRATIONS = [
  `CREATE INDEX IF NOT EXISTS "NewsSource_enabled_nextFetchAt_idx" ON "NewsSource"("enabled", "nextFetchAt")`,
  `CREATE INDEX IF NOT EXISTS "NewsItem_canonicalEntityKey_idx" ON "NewsItem"("canonicalEntityKey")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Publication_roadmapItemId_key" ON "Publication"("roadmapItemId")`,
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

async function getTableColumns(client: Client, table: string): Promise<Set<string>> {
  const res = await client.execute(`PRAGMA table_info("${table}")`);
  return new Set(res.rows.map((r) => String(r.name)));
}

async function main() {
  const { client, target } = connect();
  console.log(`target: ${target}${apply ? "  (APPLY)" : "  (dry-run)"}`);

  const tables = new Set(
    (await client.execute(`SELECT name FROM sqlite_master WHERE type='table'`)).rows.map((r) =>
      String(r.name)
    )
  );
  if (!tables.has("NewsSource") || !tables.has("NewsItem") || !tables.has("IngestJob") || !tables.has("Publication")) {
    console.log("Required tables do not exist yet; run `yarn db:turso:init` first.");
    return;
  }

  const columnsByTable = new Map<string, Set<string>>();
  for (const table of ["NewsSource", "NewsItem", "IngestJob", "Publication"]) {
    columnsByTable.set(table, await getTableColumns(client, table));
  }

  const pendingCols: TableColumnMigration[] = [];
  for (const item of COLUMN_MIGRATIONS) {
    const exists = columnsByTable.get(item.table)?.has(item.column) ?? false;
    console.log(`  ${item.table}.${item.column}: ${exists ? "already there" : "will be added"}`);
    if (!exists) pendingCols.push(item);
  }

  if (pendingCols.length === 0) {
    console.log("\nColumns already up to date (ensuring indexes exist if --apply).");
    if (!apply) return;
  }
  if (!apply) {
    console.log("\nDry-run only. Re-run with --apply after reviewing.");
    return;
  }

  const statements = [...pendingCols.map((c) => c.sql), ...INDEX_MIGRATIONS];
  await client.batch(statements, "write");
  console.log(`Applied ${statements.length} DDL statement(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
