import { describe, expect, it } from "vitest";
import {
  checkMigration,
  findViolations,
  LAST_GRANDFATHERED,
} from "./verify-migration-compat.mjs";

const NEW = `${String(LAST_GRANDFATHERED + 1).padStart(4, "0")}_x.sql`;
const marked = (kind, sql) =>
  `-- expand-contract: ${kind} o Worker no ar não depende do valor\n${sql}`;

describe("a default replaced by null", () => {
  it.each([
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT NULL;',
    'ALTER TABLE "t" ALTER "c" SET DEFAULT NULL;',
    'alter table "t" alter column "c" set\n  default\n  null;',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT /* none */ NULL;',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT NULL::text;',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT (NULL);',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT((NULL)::text);',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT CAST(NULL AS text);',
    'ALTER VIEW "v" ALTER COLUMN "c" SET DEFAULT NULL;',
    "DO $x$ BEGIN ALTER TABLE t ALTER c SET DEFAULT NULL; END $x$;",
    'ALTER TABLE "t" ALTER "c" SET DEFAULT NULL, ALTER "d" SET DEFAULT 0;',
  ])("rejects %s, and a marker releases it", (sql) => {
    const problems = checkMigration(NEW, sql);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      ": ALTER COLUMN ... SET DEFAULT NULL is not compatible"
    );
    expect(checkMigration(NEW, marked("contract", sql))).toEqual([]);
    expect(checkMigration(NEW, marked("janela", sql))).toEqual([]);
  });

  it("is reported beside another command of the same statement", () => {
    const sql =
      'ALTER TABLE "t" ALTER "a" SET DEFAULT NULL, ALTER "b" DROP DEFAULT;';
    expect(findViolations(sql).map((violation) => violation.id)).toEqual([
      "drop-default",
      "set-default-null",
    ]);
  });

  it.each([
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT nullif(1, 2);',
    "ALTER TABLE \"t\" ALTER COLUMN \"c\" SET DEFAULT NULLIF(current_setting('a.b', true), '');",
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT \'null\';',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT \'NULL\'::text;',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT null_marker();',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT coalesce(NULL, 0);',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT CAST(\'null\' AS text);',
    'ALTER TABLE "t" ALTER COLUMN "c" SET DEFAULT 0;',
    "-- SET DEFAULT NULL in a comment is fine\nSELECT 1;",
    "SELECT 'SET DEFAULT NULL in a string';",
  ])("still accepts %s", (sql) => {
    expect(checkMigration(NEW, sql)).toEqual([]);
  });
});
