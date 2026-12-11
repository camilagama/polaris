import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  getClosedDataExportDownload,
  listClosedDataExports,
  requestClosedDataExport,
} from "./closed-organization-repository";
import { TenantAuthorizationError } from "./tenant-transaction";

type Database = Parameters<typeof requestClosedDataExport>[0];

const USER = "user-1";
const ORGANIZATION = "4f1b2c3d-1111-4222-8333-444455556666";
const EXPORT_ID = "9a8b7c6d-1111-4222-8333-444455556666";
const REQUEST_ID = "0f1e2d3c-aaaa-4bbb-8ccc-ddddeeeeffff";

const NOT_UUIDS = [
  ["texto solto", "abc"],
  ["vazio", ""],
  ["versão 0", "0f1e2d3c-aaaa-0bbb-8ccc-ddddeeeeffff"],
] as const;

/** A database whose transaction answers every statement with these rows and keeps the parameters it was given. */
function answering(rows: readonly Record<string, unknown>[]) {
  const parameters: unknown[][] = [];
  const dialect = new PgDialect();
  const transaction = {
    execute: (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      parameters.push(dialect.sqlToQuery(statement).params);
      return Promise.resolve({ rows });
    },
  };
  const database = {
    transaction: (operation: (tx: typeof transaction) => Promise<unknown>) =>
      operation(transaction),
  } as unknown as Database;
  return { database, parameters };
}

/** The parameters of the last statement, the repository's own query after the transaction's `set_config` preamble. */
function queryParameters(parameters: unknown[][]): unknown[] {
  expect(parameters.length).toBeGreaterThan(1);
  return parameters.at(-1) as unknown[];
}

describe("requestClosedDataExport", () => {
  const requested = [{ requested: { id: "export-1" } }];
  const ask = (database: Database, requestId: string | null) =>
    requestClosedDataExport(database, USER, {
      formats: ["csv"],
      organizationId: ORGANIZATION,
      requestId,
    });

  it.each(NOT_UUIDS)(
    "um requestId que não é UUID (%s) segue como ausente, sem chegar ao ::uuid",
    async (_name, requestId) => {
      const { database, parameters } = answering(requested);
      await expect(ask(database, requestId)).resolves.toEqual({
        id: "export-1",
      });
      const sent = queryParameters(parameters);
      expect(sent).toEqual([ORGANIZATION, "csv", null]);
      expect(parameters.flat()).not.toContain(requestId);
    }
  );

  it("um UUID válido vai à consulta", async () => {
    const { database, parameters } = answering(requested);
    await expect(ask(database, REQUEST_ID)).resolves.toEqual({
      id: "export-1",
    });
    expect(queryParameters(parameters)).toEqual([
      ORGANIZATION,
      "csv",
      REQUEST_ID,
    ]);
  });
});

describe("getClosedDataExportDownload", () => {
  const file = [{ name: "a.zip", size_bytes: "10", storage_key: "k/a.zip" }];
  const download = (database: Database, requestId: string | null) =>
    getClosedDataExportDownload(database, USER, {
      exportId: EXPORT_ID,
      ordinal: 1,
      requestId,
    });

  it.each(NOT_UUIDS)(
    "um requestId que não é UUID (%s) segue como ausente, sem chegar ao ::uuid",
    async (_name, requestId) => {
      const { database, parameters } = answering(file);
      await expect(download(database, requestId)).resolves.toEqual({
        name: "a.zip",
        sizeBytes: 10,
        storageKey: "k/a.zip",
      });
      expect(queryParameters(parameters)).toEqual([EXPORT_ID, 1, null]);
      expect(parameters.flat()).not.toContain(requestId);
    }
  );

  it("um UUID válido vai à consulta", async () => {
    const { database, parameters } = answering(file);
    await download(database, REQUEST_ID);
    expect(queryParameters(parameters)).toEqual([EXPORT_ID, 1, REQUEST_ID]);
  });

  it("o usuário em branco é recusado antes de qualquer consulta (controle da transação falsa)", async () => {
    const { database, parameters } = answering(file);
    await expect(
      getClosedDataExportDownload(database, " ", {
        exportId: EXPORT_ID,
        ordinal: 1,
      })
    ).rejects.toBeInstanceOf(TenantAuthorizationError);
    expect(parameters).toEqual([]);
  });
});

describe("listClosedDataExports", () => {
  const PAST = "2020-01-01T00:00:00.000Z";
  const FUTURE = "2999-01-01T00:00:00.000Z";
  const copy = (
    id: string,
    status: string,
    expiresAt: string | null
  ): Record<string, unknown> => ({
    error_code: null,
    expires_at: expiresAt,
    files: [],
    formats: ["csv"],
    id,
    mode: "closed",
    ready_at: null,
    requested_at: "2019-12-01T00:00:00.000Z",
    status,
    total_bytes: null,
  });

  it("lê como expirada a cópia pronta que passou do prazo, e deixa as outras como estão", async () => {
    const { database } = answering([
      copy("past-ready", "ready", PAST),
      copy("future-ready", "ready", FUTURE),
      copy("no-deadline-ready", "ready", null),
      copy("past-failed", "failed", PAST),
      copy("past-running", "running", PAST),
    ]);
    const views = await listClosedDataExports(database, USER, ORGANIZATION);
    expect(views.map((view) => [view.id, view.status])).toEqual([
      ["past-ready", "expired"],
      ["future-ready", "ready"],
      ["no-deadline-ready", "ready"],
      ["past-failed", "failed"],
      ["past-running", "running"],
    ]);
    expect(views[0]?.expiresAt).toEqual(new Date(PAST));
    expect(views[2]?.expiresAt).toBeNull();
  });
});
