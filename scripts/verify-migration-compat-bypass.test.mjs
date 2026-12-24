import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  checkDirectory,
  checkJournal,
  checkMigration,
  findViolations,
} from "./verify-migration-compat.mjs";

const NEW = "0200_x.sql";
const DROP = 'ALTER TABLE "t" DROP COLUMN "c";';
const ids = (sql) => findViolations(sql).map((violation) => violation.id);

const root = realpathSync(mkdtempSync(join(tmpdir(), "migration-compat-")));
afterAll(() => rmSync(root, { force: true, recursive: true }));

/** A copy of the script over its own `packages/db/drizzle`, so the command line reads files of the test. */
function repository(name, migrations) {
  const directory = join(root, name, "packages", "db", "drizzle");
  mkdirSync(join(directory, "meta"), { recursive: true });
  mkdirSync(join(root, name, "scripts"), { recursive: true });
  cpSync(
    fileURLToPath(new URL("./verify-migration-compat.mjs", import.meta.url)),
    join(root, name, "scripts", "verify-migration-compat.mjs")
  );
  for (const [file, sql] of Object.entries(migrations)) {
    writeFileSync(join(directory, file), sql);
  }
  writeFileSync(
    join(directory, "meta", "_journal.json"),
    JSON.stringify({ entries: [] })
  );
  return {
    directory,
    run: () =>
      spawnSync(
        process.execPath,
        [join(root, name, "scripts", "verify-migration-compat.mjs")],
        { encoding: "utf8" }
      ),
  };
}

describe("what the migration guard must not let through", () => {
  it("checks every migration after 0077, the last one of before go-live", () => {
    expect(checkMigration("0078_x.sql", DROP)).toHaveLength(1);
  });

  it("refuses a `when` six minutes ahead of the clock", () => {
    const now = 1_792_530_000_000;
    const journal = { entries: [{ tag: "0200_x", when: now + 6 * 60 * 1000 }] };
    expect(checkJournal(journal, now)).toHaveLength(1);
  });

  it.each([
    "-- expand-contract: contracted column",
    "-- expand-contract: janelas de manutenção",
  ])("does not take `%s` for a marker", (marker) => {
    expect(checkMigration(NEW, `${marker}\n${DROP}`)).toHaveLength(1);
  });

  it("refuses a name with something before the number", () => {
    expect(checkMigration("v0001_x.sql", "SELECT 1;")).toEqual([
      "v0001_x.sql: a migration must be named NNNN_name.sql.",
    ]);
  });

  it.each([
    "TABLE",
    "VIEW",
    "MATERIALIZED VIEW",
    "SEQUENCE",
    "INDEX",
    "TYPE",
    "FUNCTION",
    "PROCEDURE",
    "ROUTINE",
    "SCHEMA",
    "DOMAIN",
  ])("refuses the rename of a %s", (kind) => {
    expect(ids(`ALTER ${kind} a RENAME TO b;`)).toEqual(["rename"]);
  });

  it("refuses DROP PROCEDURE", () => {
    expect(ids("DROP PROCEDURE public.p();")).toEqual(["drop-function"]);
  });

  it("refuses a statement whose words are split by a block comment only", () => {
    expect(ids('DROP/* old */TABLE "t";')).toEqual(["drop-table"]);
  });

  it("reads a statement written on the line of the breakpoint", () => {
    expect(ids('SELECT 1;--> statement-breakpoint DROP TABLE "t";')).toEqual([
      "drop-table",
    ]);
  });

  it.each([
    'ALTER TABLE "t" ADD COLUMN "c" numeric(10,2) NOT NULL;',
    'ALTER TABLE "t" ADD COLUMN "a" numeric(10,2) DEFAULT 0, ADD COLUMN "c" text NOT NULL;',
    'ALTER TABLE "serial" ADD COLUMN "c" text NOT NULL;',
  ])("finds the column without a default in %s", (sql) => {
    expect(ids(sql)).toEqual(["add-column-not-null"]);
  });

  it.each([
    'ALTER TABLE "t" ADD COLUMN "c" bigserial NOT NULL;',
    'ALTER TABLE "t" ADD COLUMN "c" smallserial NOT NULL;',
  ])("does not stop the compatible %s", (sql) => {
    expect(findViolations(sql)).toEqual([]);
  });

  it.each([
    'ALTER TABLE "t" ALTER COLUMN "c" DROP IDENTITY;',
    'ALTER TABLE "t" ALTER COLUMN "c" DROP EXPRESSION;',
  ])("does not read %s as the drop of a column", (sql) => {
    expect(ids(sql)).not.toContain("drop-column");
  });

  it("reads the .sql files of the directory", () => {
    const { directory } = repository("directory", { "0201_column.sql": DROP });
    expect(checkDirectory(directory)).toEqual([
      expect.stringContaining("0201_column.sql: DROP COLUMN"),
    ]);
  });

  it("fails the command on a single problem", () => {
    const result = repository("one-problem", { [NEW]: DROP }).run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("0200_x.sql: DROP COLUMN");
  });

  it("passes the command on compatible migrations", () => {
    const result = repository("clean", { [NEW]: "SELECT 1;" }).run();
    expect(result.status).toBe(0);
  });
});
