// @vitest-environment happy-dom
import type {
  LocalProductReadModel,
  ProductReadModel,
} from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deleteCall = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: vi.fn() },
    product: { delete: deleteCall, getVariants: vi.fn() },
  },
}));

import { listLocalProducts, toLocalProductRow } from "./local-products";
import type { Workspace } from "./product-commands";
import { useProductDelete } from "./use-product-delete";

const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-0000000000a1";
const DELETED_AT = "2026-12-19T12:00:00.000Z";

const PRODUCT: ProductReadModel = {
  archivedAt: "2026-10-14T12:00:00.000Z",
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000031",
  name: "Jaqueta",
  organizationId: ORGANIZATION_ID,
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 7,
};

const DELETED: ProductReadModel = {
  ...PRODUCT,
  deletedAt: DELETED_AT,
  status: "deleted",
  updatedAt: DELETED_AT,
  version: 8,
};

function deviceWith(row: LocalProductReadModel) {
  const table = new Map<string, LocalProductReadModel>([[row.id, row]]);
  const writer = {
    rows: vi.fn((_name: string) => Promise.resolve([...table.values()])),
    upsert: vi.fn((_name: string, rows: LocalProductReadModel[]) => {
      for (const item of rows) {
        table.set(item.id, item);
      }
      return Promise.resolve();
    }),
  };
  const workspace = {
    runtime: {
      localDataChanged: vi.fn(() => Promise.resolve()),
      refreshCounts: vi.fn(() => Promise.resolve()),
      syncNow: vi.fn(() => Promise.resolve()),
    },
    stores: { writer },
  } as unknown as NonNullable<Workspace>;
  return { workspace, writer };
}

beforeEach(() => {
  deleteCall.mockReset();
});

afterEach(cleanup);

async function deleteFromDevice() {
  deleteCall.mockResolvedValue({ changed: true, product: DELETED });
  const { workspace, writer } = deviceWith(toLocalProductRow(PRODUCT));
  const refresh = vi.fn();
  const onDeleted = vi.fn();
  const hook = renderHook(() =>
    useProductDelete({
      isLoading: false,
      onDeleted,
      onStart: () => undefined,
      organizationId: ORGANIZATION_ID,
      products: [PRODUCT],
      refresh,
      workspace,
    })
  );

  act(() => hook.result.current.ask(PRODUCT, [PRODUCT]));
  await act(() => hook.result.current.confirm());

  const rows = await writer.rows("products");
  return { onDeleted, refresh, rows };
}

describe("excluir produto grava a versão do servidor na cópia local", () => {
  it("o produto excluído sai da lista local de Arquivados", async () => {
    expect(
      listLocalProducts(
        [toLocalProductRow(PRODUCT)],
        ORGANIZATION_ID,
        "archived"
      )
    ).toHaveLength(1);

    const { rows } = await deleteFromDevice();

    expect(listLocalProducts(rows, ORGANIZATION_ID, "archived")).toEqual([]);
  });

  it("a linha local traz a exclusão e a versão que o servidor devolveu", async () => {
    const { rows } = await deleteFromDevice();

    expect(rows.find((row) => row.id === PRODUCT.id)).toMatchObject({
      deletedAt: DELETED_AT,
      version: 8,
    });
  });

  it("envia a versão que a lista mostrava e relê a lista uma vez", async () => {
    const { onDeleted, refresh } = await deleteFromDevice();

    expect(deleteCall).toHaveBeenCalledExactlyOnceWith({
      expectedVersion: 7,
      id: PRODUCT.id,
      organizationId: ORGANIZATION_ID,
    });
    expect(onDeleted).toHaveBeenCalledExactlyOnceWith(DELETED);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
