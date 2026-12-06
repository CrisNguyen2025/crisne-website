/**
 * Migrate Turso / local SQLite for Progressive Multimodal Analyses & Source Discovery:
 * - Columns: `IngestJob.analysisPass`, `NewsSource.sourceType`, `NewsSource.configJson`
 * - Tables & indexes: `NewsItemAnalysis`, `SourceDiscoveryJob`
 *
 *   yarn db:news-multimodal            # dry-run on Turso if configured
 *   yarn db:news-multimodal --local    # dry-run on prisma/dev.db
 *   yarn db:news-multimodal --apply    # apply DDL after reviewing dry-run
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
    table: "IngestJob",
    column: "analysisPass",
    sql: `ALTER TABLE "IngestJob" ADD COLUMN "analysisPass" TEXT`,
  },
  {
    table: "NewsSource",
    column: "sourceType",
    sql: `ALTER TABLE "NewsSource" ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'rss'`,
  },
  {
    table: "NewsSource",
    column: "configJson",
    sql: `ALTER TABLE "NewsSource" ADD COLUMN "configJson" TEXT NOT NULL DEFAULT '{}'`,
  },
];

const TABLE_MIGRATIONS: Array<{ name: string; statements: string[] }> = [
  {
    name: "NewsItemAnalysis",
    statements: [
      `CREATE TABLE IF NOT EXISTS "NewsItemAnalysis" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "newsItemId" TEXT NOT NULL,
        "passType" TEXT NOT NULL,
        "extractionMethod" TEXT NOT NULL,
        "preset" TEXT,
        "label" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "tldr" TEXT,
        "takeaways" TEXT NOT NULL DEFAULT '[]',
        "summaryMeta" TEXT,
        "isActive" BOOLEAN NOT NULL DEFAULT false,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "NewsItemAnalysis_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS "NewsItemAnalysis_newsItemId_createdAt_idx" ON "NewsItemAnalysis"("newsItemId", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "NewsItemAnalysis_newsItemId_isActive_idx" ON "NewsItemAnalysis"("newsItemId", "isActive")`,
    ],
  },
  {
    name: "SourceDiscoveryJob",
    statements: [
      `CREATE TABLE IF NOT EXISTS "SourceDiscoveryJob" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "sourceId" TEXT NOT NULL,
        "trigger" TEXT NOT NULL DEFAULT 'manual',
        "maxItems" INTEGER NOT NULL DEFAULT 5,
        "status" TEXT NOT NULL DEFAULT 'pending',
        "attempts" INTEGER NOT NULL DEFAULT 0,
        "maxAttempts" INTEGER NOT NULL DEFAULT 2,
        "lockedUntil" DATETIME,
        "lastError" TEXT,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" DATETIME NOT NULL,
        CONSTRAINT "SourceDiscoveryJob_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "NewsSource" ("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS "SourceDiscoveryJob_status_createdAt_idx" ON "SourceDiscoveryJob"("status", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "SourceDiscoveryJob_sourceId_status_idx" ON "SourceDiscoveryJob"("sourceId", "status")`,
    ],
  },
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

function collectPendingMigrations(
  tables: Set<string>,
  columnsByTable: Map<string, Set<string>>
): { statements: string[]; hasPendingChanges: boolean } {
  const statements: string[] = [];
  let hasPendingChanges = false;

  for (const item of COLUMN_MIGRATIONS) {
    const exists = columnsByTable.get(item.table)?.has(item.column) ?? false;
    console.log(`  column ${item.table}.${item.column}: ${exists ? "already there" : "will be added"}`);
    if (!exists) {
      statements.push(item.sql);
      hasPendingChanges = true;
    }
  }

  for (const tbl of TABLE_MIGRATIONS) {
    const exists = tables.has(tbl.name);
    console.log(`  table ${tbl.name}: ${exists ? "already there (ensuring indexes)" : "will be created"}`);
    if (!exists) {
      statements.push(...tbl.statements);
      hasPendingChanges = true;
    } else {
      statements.push(...tbl.statements.slice(1));
    }
  }

  return { statements, hasPendingChanges };
}

async function main() {
  const { client, target } = connect();
  console.log(`target: ${target}${apply ? "  (APPLY)" : "  (dry-run)"}`);

  const tables = new Set(
    (await client.execute(`SELECT name FROM sqlite_master WHERE type='table'`)).rows.map((r) =>
      String(r.name)
    )
  );
  if (!tables.has("NewsItem") || !tables.has("IngestJob") || !tables.has("NewsSource")) {
    console.log("Required base tables do not exist yet; run `yarn db:turso:init` first.");
    return;
  }

  const columnsByTable = new Map<string, Set<string>>();
  for (const table of ["IngestJob", "NewsSource"]) {
    columnsByTable.set(table, await getTableColumns(client, table));
  }

  const { statements, hasPendingChanges } = collectPendingMigrations(tables, columnsByTable);
  if (!hasPendingChanges) {
    console.log("\nSchema already up to date.");
    return;
  }
  if (!apply) {
    console.log(`\nDry-run only (${statements.length} statement(s) queued). Re-run with --apply after reviewing.`);
    return;
  }

  await client.batch(statements, "write");
  console.log(`Applied ${statements.length} DDL statement(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
