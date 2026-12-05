import type { BackupReaderRow } from "./backup-reader";

export const documented = (): BackupReaderRow => ({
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
