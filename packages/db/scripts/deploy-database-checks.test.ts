import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import type { BackupReaderRow } from "./backup-reader";
import { checkOwner } from "./deploy-database-checks";

const documented = (): BackupReaderRow => ({
  members: [],
  memberships: [
    { admin: false, inherit: true, role: "pg_read_all_data", set: false },
  ],
  references: 0,
  rolbypassrls: true,
  rolcanlogin: true,
  rolconfig: ["default_transaction_read_only=on"],
  rolconnlimit: 2,
  rolcreatedb: false,
  rolcreaterole: false,
  rolinherit: false,
  rolreplication: false,
  rolsuper: false,
});

function ownerClient(backupReader: BackupReaderRow | null): Client {
  const query = (text: string) => {
    if (text.includes("pg_get_userbyid(d.datdba)")) {
      return {
        rows: [
          {
            database_owner: "owner",
            migrator: "owner",
            public_owner: "pg_database_owner",
          },
        ],
      };
    }
    if (text.includes("rolsuper OR rolbypassrls")) {
      return { rows: [{ bypass: true }] };
    }
    if (text.includes("r.rolcanlogin") && text.includes("pg_shdepend")) {
      return { rows: backupReader ? [backupReader] : [] };
    }
    return { rows: [] };
  };
  return { query: async (text: string) => query(text) } as unknown as Client;
}

const NOT_DOCUMENTED =
  "the backup login polaris_backup_reader is not exactly the documented one";

describe("the backup login in the deploy database check", () => {
  it("passes before the migration when the login is absent or exactly the documented one", async () => {
    expect(await checkOwner(ownerClient(null))).toContain(
      "no backup login polaris_backup_reader"
    );
    expect(await checkOwner(ownerClient(documented()))).toContain(
      "login polaris_backup_reader: pg_read_all_data, BYPASSRLS, read-only, owns nothing"
    );
  });

  it.each<[string, Partial<BackupReaderRow>]>([
    ["not BYPASSRLS", { rolbypassrls: false }],
    ["another connection limit", { rolconnlimit: 5 }],
    ["not read-only by default", { rolconfig: null }],
    ["a superuser", { rolsuper: true }],
    ["owning something", { references: 1 }],
    ["a member of another role", { members: ["someone"] }],
  ])(
    "stops before the migration on a login that is %s",
    async (_name, change) => {
      const client = ownerClient({ ...documented(), ...change });
      await expect(checkOwner(client)).rejects.toThrow(NOT_DOCUMENTED);
    }
  );

  it("stops before the migration on a login without pg_read_all_data", async () => {
    const client = ownerClient({ ...documented(), memberships: [] });
    await expect(checkOwner(client)).rejects.toThrow(NOT_DOCUMENTED);
  });
});
