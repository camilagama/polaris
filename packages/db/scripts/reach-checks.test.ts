import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findReachChecks, type MigrationSource } from "./reach-checks";

const QUERY_START =
  /^SELECT rolname FROM \(\nSELECT r\.rolname FROM pg_catalog\.pg_roles AS r/;
const OID_LIST = /c\.oid IN \([^)]*\)/;
const drizzleDirectory = fileURLToPath(new URL("../drizzle", import.meta.url));

const check = (message: string, login = "polaris_backup_reader") => `
DO $end_state$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles AS r
     WHERE r.rolname LIKE 'polaris%' AND r.rolname <> 'polaris_x_owner'
       AND (r.rolname = '${login}'
            AND NOT EXISTS (
              SELECT 1 FROM pg_catalog.pg_class AS c
               WHERE c.oid IN ('public.some_table'::regclass, 'public.other_table'::regclass)
                 AND c.relowner = r.oid)) IS NOT TRUE
       AND pg_catalog.has_table_privilege(r.oid, 'public.some_table', 'SELECT')
  ) THEN
    RAISE EXCEPTION '${message}';
  END IF;
END
$end_state$;`;

const migration = (file: string, sql: string): MigrationSource => ({
  file,
  sql,
});

describe("the reach checks the gate without a superuser reads from the migrations", () => {
  it("finds the checks of the migrations as they are", () => {
    const real = readdirSync(drizzleDirectory)
      .sort()
      .filter((file) => file.endsWith(".sql"))
      .map((file) =>
        migration(file, readFileSync(`${drizzleDirectory}/${file}`, "utf8"))
      );
    const found = findReachChecks(real);
    expect(found.map((reach) => [reach.file, reach.tables])).toEqual([
      [
        "0105_funil_de_ativacao.sql",
        ["public.platform_internal_organizations"],
      ],
      [
        "0141_entrada_imagens.sql",
        ["public.platform_entry_art", "public.platform_entry_art_state"],
      ],
    ]);
  });

  it("finds a check whatever its message says", () => {
    const found = findReachChecks([
      migration("0900_a.sql", check("a polaris role reaches the tables")),
      migration("0901_b.sql", check("nobody but the owner may read these")),
    ]);
    expect(found.map((reach) => reach.file)).toEqual([
      "0900_a.sql",
      "0901_b.sql",
    ]);
    expect(found[1]?.tables).toEqual([
      "public.some_table",
      "public.other_table",
    ]);
    expect(found[1]?.query).toMatch(QUERY_START);
  });

  it("ignores a migration that does not name the backup login", () => {
    expect(
      findReachChecks([
        migration(
          "0900_a.sql",
          check("a polaris role reaches the tables", "polaris_other")
        ),
      ])
    ).toEqual([]);
  });

  it("refuses a migration that names the login outside a check it can read", () => {
    const outside = `DO $x$ BEGIN
      IF (SELECT count(*) FROM pg_catalog.pg_roles WHERE rolname = 'polaris_backup_reader') > 1 THEN
        RAISE EXCEPTION 'a polaris role reaches the tables';
      END IF;
    END $x$;`;
    expect(() => findReachChecks([migration("0900_a.sql", outside)])).toThrow(
      "0900_a.sql: names polaris_backup_reader but has 0 reach checks"
    );
  });

  it("does not read an earlier IF EXISTS over pg_roles into the check that names the login", () => {
    const earlier = `DO $a$ BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'polaris_x_owner'
      ) THEN
        PERFORM 1;
      END IF;
    END $a$;`;
    const [found] = findReachChecks([
      migration("0900_a.sql", `${earlier}\n${check("reaches")}`),
    ]);
    expect(found?.tables).toEqual(["public.some_table", "public.other_table"]);
    expect(found?.query).not.toContain("PERFORM");
  });

  it("refuses two checks that name the login in one migration", () => {
    expect(() =>
      findReachChecks([
        migration("0900_a.sql", `${check("one")}\n${check("two")}`),
      ])
    ).toThrow("0900_a.sql: names polaris_backup_reader but has 2 reach checks");
  });

  it("refuses a check that does not say which tables the login is left out of", () => {
    const noTables = check("reaches").replace(OID_LIST, "c.relkind = 'r'");
    expect(() => findReachChecks([migration("0900_a.sql", noTables)])).toThrow(
      "0900_a.sql: the reach check names the tables"
    );
  });
});
