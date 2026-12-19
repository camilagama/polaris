import { EXPENSE_GROUPS } from "@polaris/domain/expenses/expense";
import { drizzle } from "drizzle-orm/pg-proxy";
import { describe, expect, it } from "vitest";
import { listExpenseCategories } from "./expense-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";
import { TenantAuthorizationError } from "./tenant-transaction";

const LIST_STATEMENT = /^select "archived_at"/;
const ARCHIVED_ONLY = /"archived_at" is not null/;
const ACTIVE_ONLY = /"archived_at" is null/;
const ANY_ARCHIVE_FILTER = /"archived_at" is (not )?null/;
const ORDER_BY = /order by (.+)$/;
const ORDER_TERM = /^"expense_categories"\."(\w+)" (asc|desc)$/;
const NAME_ID_ASC =
  /order by "expense_categories"\."name" asc, "expense_categories"\."id" asc\b/;
const ORGANIZATION_PARAMETER = /"organization_id" = \$1/;

const ORGANIZATION = "org-1";
const identity: TenantRequestIdentity = {
  capability: "expense:create",
  organizationId: ORGANIZATION,
  role: "owner",
  userId: "user-1",
};

const COLUMNS = [
  "archivedAt",
  "createdAt",
  "groupKey",
  "id",
  "name",
  "organizationId",
  "systemKey",
  "updatedAt",
  "version",
] as const;

interface StoredCategory {
  archivedAt: Date | null;
  groupKey: string;
  id: string;
  name: string;
}

const NOW = new Date("2026-01-01T00:00:00.000Z");

function category(
  id: string,
  groupKey: string,
  name: string,
  archivedAt: Date | null = null
): StoredCategory {
  return { archivedAt, groupKey, id, name };
}

function orderTerms(sql: string): { column: string; sign: 1 | -1 }[] {
  const clause = ORDER_BY.exec(sql)?.[1] ?? "";
  return clause.split(", ").flatMap((term) => {
    const match = ORDER_TERM.exec(term);
    return match
      ? [{ column: match[1] as string, sign: match[2] === "desc" ? -1 : 1 }]
      : [];
  }) as { column: string; sign: 1 | -1 }[];
}

function compareBy(
  terms: { column: string; sign: 1 | -1 }[],
  a: StoredCategory,
  b: StoredCategory
) {
  for (const { column, sign } of terms) {
    const left = a[column as "id" | "name"];
    const right = b[column as "id" | "name"];
    if (left !== right) {
      return left < right ? -sign : sign;
    }
  }
  return 0;
}

/**
 * A transaction that builds the repository's real statements and answers the
 * list with the stored rows the statement asks for: the archived filter and the
 * order by clause are read from the SQL text; without a clause the rows keep
 * their storage order, so a dropped or flipped condition changes the rows, not
 * only a string.
 */
function transactionWith(stored: readonly StoredCategory[]) {
  const statements: { params: unknown[]; sql: string }[] = [];
  const database = drizzle((sql, params) => {
    statements.push({ params, sql });
    if (!LIST_STATEMENT.test(sql)) {
      return Promise.resolve({ rows: stored.length > 0 ? [["existing"]] : [] });
    }
    let rows = [...stored];
    if (ARCHIVED_ONLY.test(sql)) {
      rows = rows.filter((row) => row.archivedAt !== null);
    } else if (ACTIVE_ONLY.test(sql)) {
      rows = rows.filter((row) => row.archivedAt === null);
    }
    const terms = orderTerms(sql);
    rows.sort((a, b) => compareBy(terms, a, b));
    return Promise.resolve({
      rows: rows.map((row) =>
        COLUMNS.map((column) => {
          if (column === "createdAt" || column === "updatedAt") {
            return NOW.toISOString();
          }
          if (column === "organizationId") {
            return ORGANIZATION;
          }
          if (column === "version") {
            return 1;
          }
          if (column === "systemKey") {
            return null;
          }
          return column === "archivedAt"
            ? (row.archivedAt?.toISOString() ?? null)
            : row[column];
        })
      ),
    });
  });
  return {
    statements,
    transaction: database as unknown as TenantRequestTransaction,
  };
}

const listSql = (statements: { sql: string }[]) =>
  statements.find(({ sql }) => LIST_STATEMENT.test(sql))?.sql ?? "";

const ARCHIVED_AT = new Date("2026-02-01T00:00:00.000Z");

const mixed: StoredCategory[] = [
  category("id-1", "other", "Zeta"),
  category("id-2", "taxes", "Beta"),
  category("id-3", "commercial", "Zeta"),
  category("id-4", "financial", "Alfa"),
  category("id-5", "operational", "Mid"),
  category("id-6", "commercial", "Alfa"),
  category("id-7", "taxes", "Alfa"),
];

describe("listExpenseCategories order", () => {
  it("lists by the fixed group order, then name, then id", async () => {
    const { transaction } = transactionWith(mixed);
    const listed = await listExpenseCategories(transaction, identity);
    expect(listed.map((row) => [row.groupKey, row.name, row.id])).toEqual([
      ["commercial", "Alfa", "id-6"],
      ["commercial", "Zeta", "id-3"],
      ["operational", "Mid", "id-5"],
      ["financial", "Alfa", "id-4"],
      ["taxes", "Alfa", "id-7"],
      ["taxes", "Beta", "id-2"],
      ["other", "Zeta", "id-1"],
    ]);
  });

  it("follows the order of EXPENSE_GROUPS, whatever the storage order", async () => {
    const reversed = [...EXPENSE_GROUPS]
      .reverse()
      .map((group, index) => category(`id-${index}`, group.key, "Nome"));
    const { transaction } = transactionWith(reversed);
    const listed = await listExpenseCategories(transaction, identity);
    expect(listed.map((row) => row.groupKey)).toEqual(
      EXPENSE_GROUPS.map((group) => group.key)
    );
  });

  it("breaks a tie of two equal names by id", async () => {
    const { transaction } = transactionWith([
      category("id-b", "taxes", "Igual"),
      category("id-c", "taxes", "Igual"),
      category("id-a", "taxes", "Igual"),
    ]);
    const listed = await listExpenseCategories(transaction, identity);
    expect(listed.map((row) => row.id)).toEqual(["id-a", "id-b", "id-c"]);
  });

  it("puts a group it does not know at the end", async () => {
    const { transaction } = transactionWith([
      category("id-1", "mystery", "Aaa"),
      category("id-2", "other", "Zzz"),
      category("id-3", "commercial", "Mmm"),
    ]);
    const listed = await listExpenseCategories(transaction, identity);
    expect(listed.map((row) => row.groupKey)).toEqual([
      "commercial",
      "other",
      "mystery",
    ]);
  });

  it("asks the database for name ascending, then id ascending", async () => {
    const { statements, transaction } = transactionWith(mixed);
    await listExpenseCategories(transaction, identity);
    expect(listSql(statements)).toMatch(NAME_ID_ASC);
  });
});

describe("listExpenseCategories status", () => {
  const stored = [
    category("id-1", "taxes", "Ativa"),
    category("id-2", "taxes", "Arquivada", ARCHIVED_AT),
    category("id-3", "other", "Outra ativa"),
    category("id-4", "other", "Outra arquivada", ARCHIVED_AT),
  ];

  it("lists only the active ones when no option is given", async () => {
    const { statements, transaction } = transactionWith(stored);
    const listed = await listExpenseCategories(transaction, identity);
    expect(listed.map((row) => row.id)).toEqual(["id-1", "id-3"]);
    expect(listSql(statements)).toMatch(ACTIVE_ONLY);
    expect(listSql(statements)).not.toMatch(ARCHIVED_ONLY);
  });

  it("lists only the active ones for status active", async () => {
    const { transaction } = transactionWith(stored);
    const listed = await listExpenseCategories(transaction, identity, {
      status: "active",
    });
    expect(listed.map((row) => row.id)).toEqual(["id-1", "id-3"]);
  });

  it("lists only the archived ones for status archived", async () => {
    const { statements, transaction } = transactionWith(stored);
    const listed = await listExpenseCategories(transaction, identity, {
      status: "archived",
    });
    expect(listed.map((row) => row.id)).toEqual(["id-2", "id-4"]);
    expect(listSql(statements)).toMatch(ARCHIVED_ONLY);
  });

  it("lists all of them for status all", async () => {
    const { statements, transaction } = transactionWith(stored);
    const listed = await listExpenseCategories(transaction, identity, {
      status: "all",
    });
    expect(listed.map((row) => row.id)).toEqual([
      "id-2",
      "id-1",
      "id-4",
      "id-3",
    ]);
    expect(listSql(statements)).not.toMatch(ANY_ARCHIVE_FILTER);
  });

  it("always filters by the organization of the identity", async () => {
    const { statements, transaction } = transactionWith(stored);
    await listExpenseCategories(transaction, identity);
    const list = statements.find(({ sql }) => LIST_STATEMENT.test(sql));
    expect(list?.sql).toMatch(ORGANIZATION_PARAMETER);
    expect(list?.params).toEqual([ORGANIZATION]);
  });
});

describe("listExpenseCategories capability", () => {
  it.each(["expense:read", "sale:create", ""])(
    "refuses %j before reading anything",
    async (capability) => {
      const { statements, transaction } = transactionWith(mixed);
      await expect(
        listExpenseCategories(transaction, { ...identity, capability })
      ).rejects.toBeInstanceOf(TenantAuthorizationError);
      expect(statements).toEqual([]);
    }
  );
});
