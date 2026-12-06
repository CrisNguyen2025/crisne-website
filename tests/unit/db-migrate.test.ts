import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createClient } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import { computeMigrationChecksum, runMigrations, splitSqlStatements } from "@/scripts/db-migrate";

describe("scripts/db-migrate ledger runner", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("splits SQL statements while stripping comment lines", () => {
    const stmts = splitSqlStatements(`
      -- leading comment
      CREATE TABLE "Foo" ("id" TEXT PRIMARY KEY);
      CREATE INDEX "Foo_id_idx" ON "Foo"("id");
    `);
    expect(stmts).toHaveLength(2);
    expect(stmts[0]).toContain('CREATE TABLE "Foo"');
  });

  it("stays strictly dry-run without apply and tracks checksums once applied", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "db-migrate-test-"));
    tempDirs.push(dir);
    const migDir = path.join(dir, "migrations");
    fs.mkdirSync(migDir, { recursive: true });
    const dbFile = path.join(dir, "test.sqlite");

    const m0 = 'CREATE TABLE IF NOT EXISTS "Sample" ("id" TEXT NOT NULL PRIMARY KEY);';
    const m1 = 'ALTER TABLE "Sample" ADD COLUMN "label" TEXT;';
    fs.writeFileSync(path.join(migDir, "0000_init.sql"), m0, "utf8");
    fs.writeFileSync(path.join(migDir, "0001_add_label.sql"), m1, "utf8");

    const client = createClient({ url: `file:${dbFile}` });
    try {
      const dry = await runMigrations({ client, migrationsDir: migDir, apply: false });
      expect(dry.pending).toEqual(["0000_init.sql", "0001_add_label.sql"]);
      expect(dry.executed).toEqual([]);

      const tablesBefore = await client.execute("SELECT name FROM sqlite_master WHERE type='table'");
      expect(tablesBefore.rows).toHaveLength(0);

      const applied = await runMigrations({ client, migrationsDir: migDir, apply: true });
      expect(applied.executed).toEqual(["0000_init.sql", "0001_add_label.sql"]);

      const idempotent = await runMigrations({ client, migrationsDir: migDir, apply: true });
      expect(idempotent.appliedAlready).toEqual(["0000_init.sql", "0001_add_label.sql"]);
      expect(idempotent.pending).toEqual([]);
      expect(idempotent.executed).toEqual([]);

      // Drift detection when an already-applied migration file is mutated
      fs.writeFileSync(path.join(migDir, "0001_add_label.sql"), `${m1}\nCREATE INDEX idx_sample ON "Sample"("label");`, "utf8");
      expect(computeMigrationChecksum(m1)).not.toBe(
        computeMigrationChecksum(fs.readFileSync(path.join(migDir, "0001_add_label.sql"), "utf8"))
      );
      await expect(runMigrations({ client, migrationsDir: migDir, apply: false })).rejects.toThrow(
        /Checksum mismatch/
      );
    } finally {
      client.close();
    }
  });
});
