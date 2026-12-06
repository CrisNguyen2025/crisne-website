/**
 * Migrate Turso / local SQLite for:
 * 1) `NewsSourceScan.itemsJson` (stores `# title` list of newly queued items per scan run)
 * 2) Upgrading existing GitHub `commits.atom` NewsSources (e.g. `vercel/next.js/commits.atom`)
 *    to `releases.atom` so techstack sources follow versioning instead of raw commits.
 *
 *   yarn db:news-scan-items            # dry-run on Turso if configured
 *   yarn db:news-scan-items --local    # dry-run on prisma/dev.db
 *   yarn db:news-scan-items --apply    # apply changes after reviewing dry-run
 */
import * as fs from "fs";
import * as path from "path";
import { createClient, type Client } from "@libsql/client";
import { parseGithubRepoFeedUrl } from "../lib/news/versioning";

const envPath = path.join(__dirname, "../.env.local");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const apply = process.argv.includes("--apply");
const local = process.argv.includes("--local");

function connect(): { client: Client; target: string } {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!local && url && authToken) {
    return { client: createClient({ url, authToken }), target: "turso" };
  }
  const file = path.join(__dirname, "../prisma/dev.db");
  return { client: createClient({ url: `file:${file}` }), target: "prisma/dev.db" };
}

interface CommitsUpgrade {
  id: string;
  name: string;
  fromUrl: string;
  toUrl: string;
}

async function findGithubCommitsUpgrades(client: Client): Promise<CommitsUpgrade[]> {
  const sourcesRes = await client.execute(`SELECT "id", "name", "feedUrl" FROM "NewsSource"`);
  const existingUrls = new Set(sourcesRes.rows.map((r) => String(r.feedUrl).toLowerCase()));
  const upgrades: CommitsUpgrade[] = [];

  for (const row of sourcesRes.rows) {
    const feedUrl = String(row.feedUrl);
    const parsed = parseGithubRepoFeedUrl(feedUrl);
    if (!parsed || parsed.kind !== "commits") continue;
    const toUrl = `https://github.com/${parsed.owner}/${parsed.repo}/releases.atom`;
    if (existingUrls.has(toUrl.toLowerCase())) {
      console.log(`  skip upgrade "${String(row.name)}" (${feedUrl}): ${toUrl} already exists`);
      continue;
    }
    upgrades.push({ id: String(row.id), name: String(row.name), fromUrl: feedUrl, toUrl });
  }
  return upgrades;
}

async function main() {
  const { client, target } = connect();
  console.log(`target: ${target}${apply ? "  (APPLY)" : "  (dry-run)"}`);

  const tables = new Set(
    (await client.execute(`SELECT name FROM sqlite_master WHERE type='table'`)).rows.map((r) =>
      String(r.name)
    )
  );
  if (!tables.has("NewsSourceScan") || !tables.has("NewsSource")) {
    console.log("NewsSource / NewsSourceScan table missing; run `yarn db:news-source-cache --apply` first.");
    return;
  }

  const scanCols = new Set(
    (await client.execute(`PRAGMA table_info("NewsSourceScan")`)).rows.map((r) => String(r.name))
  );
  const needsItemsJson = !scanCols.has("itemsJson");
  console.log(`  NewsSourceScan.itemsJson: ${needsItemsJson ? "will be added" : "already there"}`);

  const commitsUpgrades = await findGithubCommitsUpgrades(client);
  if (commitsUpgrades.length === 0) {
    console.log("  GitHub commits.atom upgrades: none");
  } else {
    for (const item of commitsUpgrades) {
      console.log(`  upgrade "${item.name}": ${item.fromUrl} -> ${item.toUrl}`);
    }
  }

  if (!needsItemsJson && commitsUpgrades.length === 0) {
    console.log("\nSchema and sources already up to date.");
    return;
  }
  if (!apply) {
    console.log("\nDry-run only. Re-run with --apply after reviewing.");
    return;
  }

  if (needsItemsJson) {
    await client.execute(`ALTER TABLE "NewsSourceScan" ADD COLUMN "itemsJson" TEXT NOT NULL DEFAULT '[]'`);
    console.log("Added NewsSourceScan.itemsJson column.");
  }

  for (const item of commitsUpgrades) {
    await client.execute({
      sql: `UPDATE "NewsSource" SET "feedUrl" = ?, "etag" = NULL, "lastModified" = NULL, "lastError" = NULL WHERE "id" = ?`,
      args: [item.toUrl, item.id],
    });
    console.log(`Upgraded source "${item.name}" to ${item.toUrl}.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
