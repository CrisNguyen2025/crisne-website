/**
 * Migrate Turso / local SQLite for News Summary v3 (`NewsItem.summaryMeta`, `IngestJob.preset`):
 *
 *   yarn db:news-summary-v3            # dry-run on Turso if configured
 *   yarn db:news-summary-v3 --local    # dry-run on prisma/dev.db
 *   yarn db:news-summary-v3 --apply    # apply DDL after reviewing dry-run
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
    table: "NewsItem",
    column: "summaryMeta",
    sql: `ALTER TABLE "NewsItem" ADD COLUMN "summaryMeta" TEXT`,
  },
  {
    table: "IngestJob",
    column: "preset",
    sql: `ALTER TABLE "IngestJob" ADD COLUMN "preset" TEXT`,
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

async function main() {
  const { client, target } = connect();
  console.log(`target: ${target}${apply ? "  (APPLY)" : "  (dry-run)"}`);

  const tables = new Set(
    (await client.execute(`SELECT name FROM sqlite_master WHERE type='table'`)).rows.map((r) =>
      String(r.name)
    )
  );
  if (!tables.has("NewsItem") || !tables.has("IngestJob")) {
    console.log("Required tables do not exist yet; run `yarn db:turso:init` first.");
    return;
  }

  const columnsByTable = new Map<string, Set<string>>();
  for (const table of ["NewsItem", "IngestJob"]) {
    columnsByTable.set(table, await getTableColumns(client, table));
  }

  const pendingCols: TableColumnMigration[] = [];
  for (const item of COLUMN_MIGRATIONS) {
    const exists = columnsByTable.get(item.table)?.has(item.column) ?? false;
    console.log(`  ${item.table}.${item.column}: ${exists ? "already there" : "will be added"}`);
    if (!exists) pendingCols.push(item);
  }

  if (pendingCols.length === 0) {
    console.log("\nColumns already up to date.");
    return;
  }
  if (!apply) {
    console.log("\nDry-run only. Re-run with --apply after reviewing.");
    return;
  }

  const statements = pendingCols.map((c) => c.sql);
  await client.batch(statements, "write");
  console.log(`Applied ${statements.length} DDL statement(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
