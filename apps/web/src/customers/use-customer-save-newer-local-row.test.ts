import type { CustomerReadModel } from "@polaris/contracts";
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { FakeWriter } from "../offline/test-support";
import { toLocalCustomerRow } from "./local-customers";
import { keepLocalRow } from "./use-customer-save";

const ANSWER: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Marina",
  notes: null,
  organizationId: "loja-a",
  phone: "11 99999-0000",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 2,
};

/** O que outro aparelho deixou: o mesmo cliente, arquivado. */
const archivedAt = (version: number, id = ANSWER.id) =>
  toLocalCustomerRow({
    ...ANSWER,
    archivedAt: "2026-10-14T12:05:00.000Z",
    id,
    status: "archived",
    updatedAt: "2026-10-14T12:05:00.000Z",
    version,
  });

function deviceWith(...rows: ReturnType<typeof archivedAt>[]) {
  const writer = new FakeWriter();
  for (const row of rows) {
    writer.data.customers.set(row.id, row);
  }
  return {
    workspace: { stores: { writer } } as unknown as LocalWorkspace,
    writer,
  };
}

describe("a resposta atrasada e a cópia do cliente no aparelho", () => {
  it("não troca uma linha mais nova: o arquivado segue arquivado", async () => {
    const { workspace, writer } = deviceWith(archivedAt(3));

    await keepLocalRow(workspace, ANSWER);

    expect(writer.customer(ANSWER.id)).toEqual(archivedAt(3));
  });

  it("grava a linha que o aparelho não tem, sem olhar a versão das outras", async () => {
    const other = archivedAt(9, "0199c2d0-0000-7000-8000-000000000002");
    const { workspace, writer } = deviceWith(other);

    await keepLocalRow(workspace, ANSWER);

    expect(writer.customer(ANSWER.id)).toEqual(toLocalCustomerRow(ANSWER));
    expect(writer.customer(other.id)).toEqual(other);
  });

  it.each([
    ["mais velha", 1],
    ["na mesma versão", 2],
  ])("troca a linha %s pela da resposta", async (_case, version) => {
    const { workspace, writer } = deviceWith(archivedAt(version));

    await keepLocalRow(workspace, ANSWER);

    expect(writer.customer(ANSWER.id)).toEqual(toLocalCustomerRow(ANSWER));
  });

  it("falha como a gravação quando a leitura da linha local falha, sem gravar", async () => {
    const { workspace, writer } = deviceWith(archivedAt(1));
    const failure = new Error("leitura");
    vi.spyOn(writer, "rows").mockRejectedValue(failure);
    const upsert = vi.spyOn(writer, "upsert");

    await expect(keepLocalRow(workspace, ANSWER)).rejects.toBe(failure);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("sem a cópia local não lê nem grava", async () => {
    await expect(keepLocalRow(null, ANSWER)).resolves.toBeUndefined();
  });
});
