import type { ProductReadModel } from "@polaris/contracts";
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

import { FakeWriter } from "../offline/test-support";
import { toLocalProductRow } from "./local-products";
import { keepLocalRow, type Workspace } from "./product-commands";

const ANSWER: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Camiseta",
  organizationId: "loja-a",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 2,
};

/** O que outro aparelho deixou: o mesmo produto, arquivado. */
const archivedAt = (version: number, id = ANSWER.id) =>
  toLocalProductRow({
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
    writer.data.products.set(row.id, row);
  }
  return {
    workspace: { stores: { writer } } as unknown as Workspace,
    writer,
  };
}

describe("a resposta atrasada e a cópia do produto no aparelho", () => {
  it("não troca uma linha mais nova: o arquivado segue arquivado", async () => {
    const { workspace, writer } = deviceWith(archivedAt(3));

    await keepLocalRow(workspace, ANSWER);

    expect(writer.product(ANSWER.id)).toEqual(archivedAt(3));
  });

  it("grava a linha que o aparelho não tem, sem olhar a versão das outras", async () => {
    const other = archivedAt(9, "0199c2d0-0000-7000-8000-000000000002");
    const { workspace, writer } = deviceWith(other);

    await keepLocalRow(workspace, ANSWER);

    expect(writer.product(ANSWER.id)).toEqual(toLocalProductRow(ANSWER));
    expect(writer.product(other.id)).toEqual(other);
  });

  it.each([
    ["mais velha", 1],
    ["na mesma versão", 2],
  ])("troca a linha %s pela da resposta", async (_case, version) => {
    const { workspace, writer } = deviceWith(archivedAt(version));

    await keepLocalRow(workspace, ANSWER);

    expect(writer.product(ANSWER.id)).toEqual(toLocalProductRow(ANSWER));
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
