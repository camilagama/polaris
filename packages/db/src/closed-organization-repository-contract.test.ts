import { InvalidExportRequestError } from "@polaris/domain/privacy/data-export";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  getClosedDataExportDownload,
  getClosedOrganizationStatus,
  listClosedDataExports,
  listClosedOrganizations,
  requestClosedDataExport,
} from "./closed-organization-repository";
import { TenantAuthorizationError } from "./tenant-transaction";

type Database = Parameters<typeof requestClosedDataExport>[0];
type Statement = Parameters<PgDialect["sqlToQuery"]>[0];

const USER = "user-1";
const ORGANIZATION = "4f1b2c3d-1111-4222-8333-444455556666";
const EXPORT_ID = "9a8b7c6d-1111-4222-8333-444455556666";
const SELECT_LIST = /^\s*SELECT\s+([\s\S]*?)\s+FROM\s+public\./;
const COLUMN_ALIAS = /^.*\sAS\s+/;

/** A database whose transaction answers the repository's query with what `reply` gives for its text. */
function replying(reply: (text: string) => unknown[]) {
  const dialect = new PgDialect();
  const transaction = {
    execute: (statement: Statement) => {
      const { sql } = dialect.sqlToQuery(statement);
      return Promise.resolve().then(() => ({
        rows: sql.includes("set_config") ? [] : reply(sql),
      }));
    },
  };
  return {
    transaction: (operation: (tx: typeof transaction) => Promise<unknown>) =>
      operation(transaction),
  } as unknown as Database;
}

const answering = (...rows: unknown[]) => replying(() => rows);

/** A database that refuses the query the way the driver does, with the database error as the cause. */
const refusing = (refusal: Record<string, string>) =>
  replying(() => {
    throw new Error("Failed query", { cause: refusal });
  });

const closedRow: Record<string, unknown> = {
  can_recover: true,
  d7_at: "2027-01-24T03:00:00.000Z",
  d30_at: "2027-01-01T03:00:00.000Z",
  deletable_from: "2027-01-31T03:00:00.000Z",
  deletion_date: "2027-01-31",
  export_open_until: "2027-01-30T03:00:00.000Z",
  id: ORGANIZATION,
  name: "Loja Aurora",
  phase: "closing",
  recover_until: "2026-12-01T12:00:00.000Z",
  requested_at: "2026-11-01T12:00:00.000Z",
  timezone: "America/Sao_Paulo",
};

/** Only the columns the statement selects come back, as from the database. */
const selecting = (row: Record<string, unknown>) =>
  replying((text) => {
    const columns = (SELECT_LIST.exec(text)?.[1] ?? "")
      .split(",")
      .map((column) => column.trim().replace(COLUMN_ALIAS, ""));
    return [Object.fromEntries(columns.map((column) => [column, row[column]]))];
  });

const view = {
  canRecover: true,
  deletableFrom: new Date("2027-01-31T03:00:00.000Z"),
  deletionDate: "2027-01-31",
  exportOpenUntil: new Date("2027-01-30T03:00:00.000Z"),
  id: ORGANIZATION,
  milestones: {
    closure: new Date("2026-11-01T12:00:00.000Z"),
    d7: new Date("2027-01-24T03:00:00.000Z"),
    d30: new Date("2027-01-01T03:00:00.000Z"),
    deletionDay: new Date("2027-01-31T03:00:00.000Z"),
  },
  name: "Loja Aurora",
  phase: "closing",
  recoverUntil: new Date("2026-12-01T12:00:00.000Z"),
  requestedAt: new Date("2026-11-01T12:00:00.000Z"),
  timezone: "America/Sao_Paulo",
};

describe("a loja encerrada que o dono vê", () => {
  it("cada data e o poder de recuperar chegam da coluna certa", async () => {
    await expect(
      listClosedOrganizations(selecting(closedRow), USER)
    ).resolves.toEqual([view]);
    await expect(
      getClosedOrganizationStatus(selecting(closedRow), USER, ORGANIZATION)
    ).resolves.toEqual(view);
  });

  it("passado o prazo de recuperar, a tela não oferece a recuperação", async () => {
    const closed = { ...closedRow, can_recover: false, phase: "closed" };
    await expect(
      getClosedOrganizationStatus(selecting(closed), USER, ORGANIZATION)
    ).resolves.toMatchObject({ canRecover: false, phase: "closed" });
  });

  it("a loja de outro dono, ou que não existe, volta nula", async () => {
    await expect(
      getClosedOrganizationStatus(answering(), USER, ORGANIZATION)
    ).resolves.toBeNull();
  });
});

const ask = (database: Database) =>
  requestClosedDataExport(database, USER, {
    formats: ["csv"],
    organizationId: ORGANIZATION,
  });
const download = (database: Database) =>
  getClosedDataExportDownload(database, USER, {
    exportId: EXPORT_ID,
    ordinal: 1,
  });
const ACCESS_REFUSALS = ["tenant_access_denied", "tenant_context_required"];

describe("as recusas do banco viram a recusa que a tela explica", () => {
  it.each(ACCESS_REFUSALS)(
    "pedir a cópia com %s é acesso negado",
    async (m) => {
      await expect(
        ask(refusing({ code: "42501", message: m }))
      ).rejects.toStrictEqual(
        new TenantAuthorizationError("tenant_access_denied")
      );
    }
  );

  it.each(ACCESS_REFUSALS)(
    "baixar a cópia com %s é acesso negado",
    async (m) => {
      await expect(
        download(refusing({ code: "42501", message: m }))
      ).rejects.toStrictEqual(
        new TenantAuthorizationError("tenant_access_denied")
      );
    }
  );

  it.each<[string, Record<string, string>, string]>([
    [
      "a loja já não aceita cópia",
      { code: "55000", message: "closed_export_unavailable" },
      "closed_export_unavailable",
    ],
    [
      "o purge segura a linha da loja",
      { code: "55P03", message: "canceling statement due to lock timeout" },
      "closed_export_unavailable",
    ],
    [
      "já há uma cópia em andamento",
      { code: "23505", constraint: "data_exports_one_in_flight_unique" },
      "export_already_running",
    ],
    [
      "o limite do dia acabou",
      { code: "23514", constraint: "data_exports_daily_limit" },
      "export_limit_reached",
    ],
  ])("pedir a cópia quando %s", async (_label, refusal, code) => {
    await expect(ask(refusing(refusal))).rejects.toMatchObject({
      code,
      name: new InvalidExportRequestError().name,
    });
  });

  it("baixar uma cópia que não está mais disponível", async () => {
    await expect(
      download(refusing({ code: "55000", message: "export_unavailable" }))
    ).rejects.toMatchObject({ code: "export_not_available" });
  });

  it.each([
    ["pedir", ask],
    ["baixar", download],
  ])(
    "um erro que não é recusa segue como erro ao %s a cópia",
    async (_l, run) => {
      const failure = { code: "57014", message: "statement timeout" };
      await expect(run(refusing(failure))).rejects.toMatchObject({
        cause: failure,
        message: "Failed query",
      });
    }
  );
});

describe("as cópias listadas ao dono", () => {
  const listed = (overrides: Record<string, unknown>) =>
    listClosedDataExports(
      answering({
        error_code: null,
        expires_at: null,
        files: [],
        formats: ["csv"],
        id: EXPORT_ID,
        mode: "active",
        ready_at: null,
        requested_at: "2026-12-01T12:00:00.000Z",
        status: "requested",
        total_bytes: null,
        ...overrides,
      }),
      USER,
      ORGANIZATION
    );

  it("a cópia ainda sem arquivo não tem data de pronta nem tamanho zero", async () => {
    const [copy] = await listed({});
    expect(copy).toMatchObject({
      mode: "active",
      readyAt: null,
      totalBytes: null,
    });
  });

  it("a cópia pronta traz o nome e o tamanho de cada arquivo, e quando ficou pronta", async () => {
    const [copy] = await listed({
      expires_at: "2999-01-01T00:00:00.000Z",
      files: [{ name: "vendas.csv", ordinal: 1, sizeBytes: "120" }],
      mode: "closed",
      ready_at: "2026-12-01T12:05:00.000Z",
      status: "ready",
      total_bytes: "120",
    });
    expect(copy).toMatchObject({
      files: [{ name: "vendas.csv", ordinal: 1, sizeBytes: 120 }],
      mode: "closed",
      readyAt: new Date("2026-12-01T12:05:00.000Z"),
      status: "ready",
      totalBytes: 120,
    });
  });
});
