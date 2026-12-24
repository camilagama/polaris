import { describe, expect, it } from "vitest";
import {
  aclAsRoles,
  referenceFindings,
  restoreOutcome,
  targetFindings,
  validManifest,
} from "./restore-lib.mjs";

const reference = (change = {}) => ({
  foreign_owner_definers: 0,
  function_acl_hash: "hash-a",
  ledger_not_reapplied: 0,
  ledger_rows: 3,
  migrations: { count: 5 },
  owner_roles: 21,
  permissive_public_policies: 0,
  polaris_roles_bypassing_rls: [],
  policies: { count: 4 },
  public_executable_definers: 0,
  public_schema_acl: "acl-public",
  purge_functions: [],
  rls_tables: { forced: 7 },
  tables: { "public.sales": 10 },
  ...change,
});

const manifest = (change = {}) => ({
  environment: "staging",
  format: 1,
  pg_dump_major: 18,
  reference: reference(),
  snapshot_at: "2026-11-04T06:22:00Z",
  ...change,
});

describe("what the restore drill must not accept", () => {
  it("refuses fewer than 21 owner roles, even when the backup had as few", () => {
    const few = reference({ owner_roles: 20 });
    expect(referenceFindings(few, structuredClone(few))).toEqual([
      "polaris_*_owner roles are not the 21+ of the backup",
    ]);
  });

  it("takes for a platform error only the command of cloud_admin at the start of its line", () => {
    const stderr = [
      "pg_restore: error: could not execute query",
      "DETAIL: Command was: ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public",
    ].join("\n");
    expect(restoreOutcome(1, stderr).ok).toBe(false);
  });

  it("rewrites every block of pg_database_owner", () => {
    const sql = [
      "\\restrict abc123",
      "SET SESSION AUTHORIZATION 'pg_database_owner';",
      "SET SESSION AUTHORIZATION 'pg_database_owner';",
      "\\unrestrict abc123",
    ].join("\n");
    expect(aclAsRoles(sql)).toBe(
      "\\restrict abc123\nRESET ROLE;\nRESET ROLE;\n\\unrestrict abc123"
    );
  });

  it("refuses a SET ROLE to pg_database_owner that it could not rewrite", () => {
    const sql =
      "\\restrict abc123\nGRANT x; SET ROLE 'pg_database_owner';\n\\unrestrict abc123\n";
    expect(() => aclAsRoles(sql)).toThrow("login cannot run");
  });

  it.each([
    ["no format", { format: undefined }, "format"],
    ["pg_dump 17", { pg_dump_major: 17 }, "pg_dump_major"],
    [
      "an instant with an offset",
      { snapshot_at: "2026-11-04T06:22:00-03:00" },
      "snapshot_at",
    ],
    [
      "a negative count",
      { reference: reference({ ledger_rows: -1 }) },
      "reference.ledger_rows",
    ],
    [
      "a table count that is a text",
      { reference: reference({ tables: { "public.sales": "10" } }) },
      "reference.tables",
    ],
    [
      "a null ACL",
      { reference: reference({ public_schema_acl: null }) },
      "reference.public_schema_acl",
    ],
  ])("refuses a manifest with %s", (_name, change, field) => {
    expect(() => validManifest(manifest(change), "staging")).toThrow(field);
  });

  const target = (change) => ({
    bypass: true,
    comment: "polaris.environment=restore-drill",
    database: "drill",
    owner_roles: 21,
    relations: 0,
    session_marker: "",
    ...change,
  });

  it("refuses a session marked production", () => {
    expect(
      targetFindings(
        target({ session_marker: "production" }),
        "drill",
        manifest()
      )
    ).toEqual(["the session names another environment"]);
  });

  it("refuses a database with a single relation", () => {
    expect(
      targetFindings(target({ relations: 1 }), "drill", manifest())
    ).toEqual(["the database is not empty"]);
  });

  it("refuses a purge function that another runtime executes, even as in the backup", () => {
    const exposed = reference({
      purge_functions: [
        {
          function: "public.f()",
          owner: "polaris_purge_owner",
          public_execute: false,
          runtimes_with_execute:
            "polaris_privacy_runtime,polaris_tenant_runtime",
        },
      ],
    });
    expect(referenceFindings(exposed, structuredClone(exposed))).toEqual([
      expect.stringContaining("purge function public.f() is not"),
    ]);
  });

  it.each([
    [
      "two functions of a foreign owner",
      { foreign_owner_definers: 2 },
      "SECURITY DEFINER functions owned by a role that is not polaris_*_owner",
    ],
    [
      "one ledger entry without effect",
      { ledger_not_reapplied: 1 },
      "deletion ledger entries without effect",
    ],
  ])("refuses %s", (_name, change, finding) => {
    expect(referenceFindings(reference(), reference(change))).toEqual([
      finding,
    ]);
  });
});
