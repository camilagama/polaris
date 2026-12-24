import { describe, expect, it } from "vitest";
import {
  checkMigration,
  findViolations,
  LAST_GRANDFATHERED,
} from "./verify-migration-compat.mjs";

const NEW = `${String(LAST_GRANDFATHERED + 1).padStart(4, "0")}_x.sql`;
const ids = (sql) => findViolations(sql).map((violation) => violation.id);
const marked = (kind, sql) =>
  `-- expand-contract: ${kind} o Worker no ar não depende do valor\n${sql}`;

describe("a column that stops filling itself", () => {
  it.each([
    ['ALTER TABLE "t" ALTER COLUMN "c" DROP DEFAULT;', "DROP DEFAULT"],
    ['ALTER TABLE "t" ALTER "c" DROP DEFAULT;', "DROP DEFAULT"],
    [
      "DO $x$ BEGIN ALTER TABLE t ALTER c DROP DEFAULT; END $x$;",
      "DROP DEFAULT",
    ],
    ['ALTER TABLE "t" ALTER COLUMN "c" DROP IDENTITY;', "DROP IDENTITY"],
    ['ALTER TABLE "t" ALTER "c" DROP IDENTITY IF EXISTS;', "DROP IDENTITY"],
    [
      "DO $x$ BEGIN ALTER TABLE t ALTER COLUMN c DROP IDENTITY; END $x$;",
      "DROP IDENTITY",
    ],
    ['ALTER TABLE "t" ALTER COLUMN "c" DROP EXPRESSION;', "DROP EXPRESSION"],
    ['ALTER TABLE "t" ALTER "c" DROP EXPRESSION IF EXISTS;', "DROP EXPRESSION"],
    [
      "DO $x$ BEGIN ALTER TABLE t ALTER c DROP EXPRESSION; END $x$;",
      "DROP EXPRESSION",
    ],
    ['alter table "t" alter column "c" drop\n  default;', "DROP DEFAULT"],
    ['alter table "t" alter column "c" drop\n  identity;', "DROP IDENTITY"],
    ['alter table "t" alter column "c" drop\n  expression;', "DROP EXPRESSION"],
  ])("rejects %s, and a marker releases it", (sql, command) => {
    const problems = checkMigration(NEW, sql);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      `: ALTER COLUMN ... ${command} is not compatible`
    );
    expect(problems[0]).not.toContain("DROP COLUMN");
    expect(checkMigration(NEW, marked("contract", sql))).toEqual([]);
    expect(checkMigration(NEW, marked("janela", sql))).toEqual([]);
  });

  it("reports each of the three commands of one statement", () => {
    expect(
      ids(
        'ALTER TABLE "t" ALTER "a" DROP DEFAULT, ALTER "b" DROP IDENTITY, ALTER "c" DROP EXPRESSION;'
      )
    ).toEqual(["drop-default", "drop-identity", "drop-expression"]);
  });

  it.each([
    'ALTER TABLE "t" ALTER COLUMN "c" DROP NOT NULL;',
    'ALTER TABLE "t" ALTER "c" DROP NOT NULL;',
    'ALTER TABLE "t" DROP CONSTRAINT "k";',
    "-- DROP DEFAULT in a comment is fine\nSELECT 1;",
    "SELECT 'DROP IDENTITY in a string';",
  ])("still accepts %s", (sql) => {
    expect(checkMigration(NEW, sql)).toEqual([]);
  });
});
