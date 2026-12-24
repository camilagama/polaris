import { describe, expect, it } from "vitest";
import {
  checkMigration,
  findViolations,
  LAST_GRANDFATHERED,
} from "./verify-migration-compat.mjs";

const NEW = `${String(LAST_GRANDFATHERED + 1).padStart(4, "0")}_x.sql`;
const marked = (kind, sql) =>
  `-- expand-contract: ${kind} o Worker no ar não grava nesta tabela\n${sql}`;

describe("a new NOT NULL column whose default is null", () => {
  it.each([
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT NULL;',
    'ALTER TABLE "t" ADD COLUMN "c" text DEFAULT NULL NOT NULL;',
    'ALTER TABLE "t" ADD "c" text NOT NULL DEFAULT NULL;',
    'ALTER TABLE "t" ADD COLUMN IF NOT EXISTS "c" text NOT NULL DEFAULT NULL;',
    'alter table "t" add column "c" text not null default\n  null;',
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT /* none */ NULL;',
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT NULL::text;',
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT (NULL);',
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT((NULL)::text);',
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT CAST(NULL AS text);',
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT (CAST((NULL) AS text));',
    "DO $x$ BEGIN ALTER TABLE t ADD COLUMN c text NOT NULL DEFAULT NULL; END $x$;",
    'ALTER TABLE "t" ADD COLUMN "a" int DEFAULT 0 NOT NULL, ADD COLUMN "c" text NOT NULL DEFAULT NULL;',
  ])("rejects %s, and a marker releases it", (sql) => {
    const problems = checkMigration(NEW, sql);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      ": ADD COLUMN ... NOT NULL without DEFAULT is not compatible"
    );
    expect(checkMigration(NEW, marked("contract", sql))).toEqual([]);
    expect(checkMigration(NEW, marked("janela", sql))).toEqual([]);
  });

  it("is reported once per column", () => {
    const sql =
      'ALTER TABLE "t" ADD COLUMN "a" text NOT NULL DEFAULT NULL, ADD COLUMN "b" text NOT NULL;';
    expect(findViolations(sql).map((violation) => violation.id)).toEqual([
      "add-column-not-null",
      "add-column-not-null",
    ]);
  });

  it.each([
    'ALTER TABLE "t" ADD COLUMN "c" int NOT NULL DEFAULT nullif(1, 2);',
    "ALTER TABLE \"t\" ADD COLUMN \"c\" text NOT NULL DEFAULT NULLIF(current_setting('a.b', true), '');",
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT \'null\';',
    'ALTER TABLE "t" ADD COLUMN "c" text DEFAULT \'NULL\'::text NOT NULL;',
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT CAST(\'null\' AS text);',
    'ALTER TABLE "t" ADD COLUMN "c" text NOT NULL DEFAULT null_marker();',
    'ALTER TABLE "t" ADD COLUMN "c" int NOT NULL DEFAULT coalesce(NULL, 0);',
    'ALTER TABLE "t" ADD COLUMN "c" text DEFAULT NULL;',
    'ALTER TABLE "t" ADD COLUMN "c" text NULL DEFAULT NULL::text;',
    'ALTER TABLE "t" ADD COLUMN "a" text DEFAULT NULL, ADD COLUMN "b" int NOT NULL DEFAULT 0;',
  ])("still accepts %s", (sql) => {
    expect(checkMigration(NEW, sql)).toEqual([]);
  });
});
