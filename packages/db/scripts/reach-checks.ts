import { BACKUP_READER } from "./backup-reader";

export interface ReachCheck {
  file: string;
  /** the reach query, returning the names of the roles the end state refuses */
  query: string;
  /** the tables the backup login is left out of the check for */
  tables: string[];
}

export interface MigrationSource {
  file: string;
  sql: string;
}

const ifExistsOverRoles =
  /IF EXISTS \(\s*(SELECT 1 FROM pg_catalog\.pg_roles AS r\s(?:(?!IF EXISTS)[\s\S])*?)\)\s*THEN\s*RAISE EXCEPTION '/g;
const selectOne = /^SELECT 1 /;
const exemptedTables = /c\.oid IN \(([^)]*)\)/;
const regclassLiteral = /'(public\.\w+)'::regclass/g;

/**
 * A reach check is the end-state `IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles AS r …) THEN RAISE EXCEPTION` that leaves
 * the backup login of ADR 0099 out of the refusal. It is found by naming that login, never by its message, so a new
 * migration with the same check under another message still gets the controls. A migration that names the login anywhere
 * else than in a check of this shape (a comment included) is refused: the gate cannot read its query, and the exemption would go unproved.
 */
export function findReachChecks(migrations: MigrationSource[]): ReachCheck[] {
  const checks: ReachCheck[] = [];
  for (const { file, sql } of migrations) {
    if (!sql.includes(BACKUP_READER)) {
      continue;
    }
    const found = [...sql.matchAll(ifExistsOverRoles)]
      .map((match) => match[1] as string)
      .filter((candidate) => candidate.includes(BACKUP_READER));
    if (found.length !== 1) {
      throw new Error(
        `${file}: names ${BACKUP_READER} but has ${found.length} reach checks of the shape the gate reads (one IF EXISTS over pg_catalog.pg_roles AS r that names it, then THEN RAISE EXCEPTION)`
      );
    }
    const check = found[0] as string;
    const tables = [
      ...(exemptedTables.exec(check)?.[1] ?? "").matchAll(regclassLiteral),
    ].map((match) => match[1] as string);
    if (tables.length === 0) {
      throw new Error(
        `${file}: the reach check names the tables the backup login is left out of (c.oid IN ('public.<table>'::regclass, …))`
      );
    }
    checks.push({
      file,
      query: `SELECT rolname FROM (\n${check.replace(selectOne, "SELECT r.rolname ")}\n) AS reach`,
      tables,
    });
  }
  return checks;
}
