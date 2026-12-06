/**
 * Migrate Turso / local SQLite for the `Publication` table (ADR-0022):
 *
 *   yarn db:publication            # dry-run on Turso if configured
 *   yarn db:publication --local    # dry-run on prisma/dev.db
 *   yarn db:publication --apply    # create the table and indexes after reviewing dry-run
 */
import * as fs from "fs";
import * as path from "path";
import { createClient, type Client } from "@libsql/client";

const envPath = path.join(__dirname, "../.env.local");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const apply = process.argv.includes("--apply");
const local = process.argv.includes("--local");

const PUBLICATION_DDL = [
  `CREATE TABLE IF NOT EXISTS "Publication" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "token" TEXT NOT NULL,
    "newsItemId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Publication_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Publication_token_key" ON "Publication"("token")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Publication_newsItemId_key" ON "Publication"("newsItemId")`,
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

  const fkPragma = await client.execute(`PRAGMA foreign_keys`);
  console.log(`  PRAGMA foreign_keys: ${String(fkPragma.rows[0]?.foreign_keys ?? "unknown")}`);

  if (tables.has("Publication")) {
    console.log("  Publication: already there\n\nSchema already up to date.");
    return;
  }
  console.log("  Publication: will be created");
  if (!apply) {
    console.log("\nDry-run only. Re-run with --apply after reviewing.");
    return;
  }

  await client.batch(PUBLICATION_DDL, "write");
  console.log(`Applied ${PUBLICATION_DDL.length} DDL statement(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
