// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deleteCall = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const listBalances = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances },
    product: { delete: deleteCall, getVariants },
  },
}));
vi.mock("./product-commands", () => ({
  keepLocalRow: () => Promise.resolve(),
}));

import { useProductDelete } from "./use-product-delete";

const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-0000000000aa";

const PRODUCT: ProductReadModel = {
  archivedAt: "2026-10-14T12:00:00.000Z",
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Produto 1",
  organizationId: ORGANIZATION_ID,
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 7,
};

function mount() {
  return renderHook(() =>
    useProductDelete({
      isLoading: false,
      onDeleted: () => undefined,
      onStart: () => undefined,
      organizationId: ORGANIZATION_ID,
      products: [PRODUCT],
      refresh: () => undefined,
      workspace: null,
    })
  );
}

async function confirmDelete(hook: ReturnType<typeof mount>) {
  act(() => {
    hook.result.current.ask(PRODUCT, [PRODUCT]);
  });
  await act(async () => {
    await hook.result.current.confirm();
  });
}

beforeEach(() => {
  deleteCall.mockReset();
  getVariants.mockReset();
  listBalances.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what the delete asks of the server", () => {
  it("sends the product, its version on screen and the store, so a product changed elsewhere is refused instead of deleted", async () => {
    deleteCall.mockResolvedValue({ product: PRODUCT });
    const hook = mount();

    await confirmDelete(hook);

    expect(deleteCall).toHaveBeenCalledTimes(1);
    expect(deleteCall).toHaveBeenCalledWith({
      expectedVersion: 7,
      id: PRODUCT.id,
      organizationId: ORGANIZATION_ID,
    });
  });

  it("reads the stock of every variant, archived products included, up to 100 rows, when the server refuses for stock", async () => {
    deleteCall.mockRejectedValue({
      code: "CONFLICT",
      data: { reason: "product_stock_not_empty" },
    });
    getVariants.mockResolvedValue({
      variants: [{ id: "variant-a" }, { id: "variant-b" }],
    });
    listBalances.mockResolvedValue({ entries: [{ quantity: 5 }] });
    const hook = mount();

    await confirmDelete(hook);

    expect(getVariants).toHaveBeenCalledTimes(1);
    expect(getVariants.mock.calls[0]?.[0]).toEqual({
      id: PRODUCT.id,
      organizationId: ORGANIZATION_ID,
    });
    expect(listBalances).toHaveBeenCalledTimes(1);
    expect(listBalances.mock.calls[0]?.[0]).toEqual({
      limit: 100,
      organizationId: ORGANIZATION_ID,
      productStatus: "all",
      variantIds: ["variant-a", "variant-b"],
    });
    expect(hook.result.current.refusal?.text).toContain(
      "ainda tem 5 em estoque"
    );
  });
});
