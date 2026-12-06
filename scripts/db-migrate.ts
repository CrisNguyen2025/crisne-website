import { createHash, randomUUID } from "crypto";
import { createClient, type Client } from "@libsql/client";
import * as fs from "fs";
import * as path from "path";

export interface MigrationRecord {
  id: string;
  name: string;
  checksum: string;
  appliedAt: string;
}

export interface MigrationPlanResult {
  appliedAlready: string[];
  pending: string[];
  executed: string[];
}

const CREATE_LEDGER_SQL = `
CREATE TABLE IF NOT EXISTS "_MigrationHistory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "appliedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;

const CREATE_LEDGER_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS "_MigrationHistory_name_key" ON "_MigrationHistory"("name")`;

export function computeMigrationChecksum(sql: string): string {
  const normalized = sql.replace(/\r\n/g, "\n").trim();
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

export function splitSqlStatements(sql: string): string[] {
  const lines = sql
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"));
  return lines
    .join("\n")
    .split(";")
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0);
}

function isIgnorableIdempotentError(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return message.includes("duplicate column name") || message.includes("already exists");
}

async function readLedgerIfExists(client: Client): Promise<Map<string, MigrationRecord>> {
  const tableCheck = await client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='_MigrationHistory'"
  );
  if (tableCheck.rows.length === 0) {
    return new Map();
  }
  const rows = await client.execute(
    'SELECT "id", "name", "checksum", "appliedAt" FROM "_MigrationHistory" ORDER BY "name" ASC'
  );
  const map = new Map<string, MigrationRecord>();
  for (const row of rows.rows) {
    const name = String(row.name ?? "");
    map.set(name, {
      id: String(row.id ?? ""),
      name,
      checksum: String(row.checksum ?? ""),
      appliedAt: String(row.appliedAt ?? ""),
    });
  }
  return map;
}

interface PendingMigrationFile {
  name: string;
  sql: string;
  checksum: string;
}

function collectMigrationFiles(
  files: string[],
  migrationsDir: string,
  ledger: Map<string, MigrationRecord>,
  baselineOnly: boolean
): { appliedAlready: string[]; pendingFiles: PendingMigrationFile[] } {
  const appliedAlready: string[] = [];
  const pendingFiles: PendingMigrationFile[] = [];

  for (const name of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, name), "utf8");
    const checksum = computeMigrationChecksum(sql);
    const existing = ledger.get(name);
    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(
          `Checksum mismatch for applied migration ${name}: expected ${existing.checksum}, got ${checksum}`
        );
      }
      appliedAlready.push(name);
    } else if (!baselineOnly || name.startsWith("0000_")) {
      pendingFiles.push({ name, sql, checksum });
    }
  }
  return { appliedAlready, pendingFiles };
}

async function applySingleMigrationFile(
  client: Client,
  item: PendingMigrationFile,
  baselineOnly: boolean
): Promise<void> {
  if (!baselineOnly) {
    const statements = splitSqlStatements(item.sql);
    for (const stmt of statements) {
      try {
        await client.execute(stmt);
      } catch (err) {
        if (!isIgnorableIdempotentError(err)) {
          throw new Error(`Migration ${item.name} failed on statement "${stmt.slice(0, 80)}": ${String(err)}`);
        }
      }
    }
  }
  await client.execute({
    sql: 'INSERT INTO "_MigrationHistory" ("id", "name", "checksum", "appliedAt") VALUES (?, ?, ?, CURRENT_TIMESTAMP)',
    args: [randomUUID(), item.name, item.checksum],
  });
}

export async function runMigrations(options: {
  client: Client;
  migrationsDir: string;
  apply?: boolean;
  baselineOnly?: boolean;
}): Promise<MigrationPlanResult> {
  const { client, migrationsDir, apply = false, baselineOnly = false } = options;
  if (!fs.existsSync(migrationsDir)) {
    return { appliedAlready: [], pending: [], executed: [] };
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  const ledger = await readLedgerIfExists(client);
  const { appliedAlready, pendingFiles } = collectMigrationFiles(
    files,
    migrationsDir,
    ledger,
    baselineOnly
  );
  const pending = pendingFiles.map((item) => item.name);
  if (!apply || pendingFiles.length === 0) {
    return { appliedAlready, pending, executed: [] };
  }

  await client.execute(CREATE_LEDGER_SQL);
  await client.execute(CREATE_LEDGER_INDEX_SQL);

  const executed: string[] = [];
  for (const item of pendingFiles) {
    await applySingleMigrationFile(client, item, baselineOnly);
    executed.push(item.name);
  }

  return { appliedAlready, pending, executed };
}

function resolveTargetUrl(argv: string[]): { url: string; authToken?: string } {
  const urlIdx = argv.indexOf("--url");
  if (urlIdx >= 0 && argv[urlIdx + 1]) {
    return { url: argv[urlIdx + 1] };
  }
  if (argv.includes("--remote")) {
    const remoteUrl = process.env.TURSO_DATABASE_URL?.trim();
    const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
    if (!remoteUrl || !authToken) {
      throw new Error("Missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN for --remote migration.");
    }
    return { url: remoteUrl, authToken };
  }
  const localFile = path.resolve(__dirname, "..", "prisma", "dev.db");
  return { url: `file:${localFile}` };
}

async function main() {
  const argv = process.argv.slice(2);
  const apply = argv.includes("--apply");
  const baselineOnly = argv.includes("--baseline-only");
  const isStatus = argv.includes("--status");
  const { url, authToken } = resolveTargetUrl(argv);
  const migrationsDir = path.resolve(__dirname, "..", "prisma", "migrations-turso");

  const client = createClient(authToken ? { url, authToken } : { url });
  try {
    const res = await runMigrations({
      client,
      migrationsDir,
      apply: apply && !isStatus,
      baselineOnly,
    });
    console.log(
      JSON.stringify(
        {
          target: url.startsWith("file:") ? url : "turso-remote",
          mode: apply && !isStatus ? "apply" : "dry-run",
          appliedAlready: res.appliedAlready,
          pending: res.pending,
          executed: res.executed,
        },
        null,
        2
      )
    );
  } finally {
    client.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("[db-migrate]", err);
    process.exit(1);
  });
}
