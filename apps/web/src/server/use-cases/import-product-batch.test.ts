import type { ProductImportRowInput } from "@polaris/contracts";
import { EntitlementLimitReachedError } from "@polaris/domain/billing/entitlements";
import {
  ProductCategoryUnavailableError,
  ProductIdConflictError,
} from "@polaris/domain/catalog/product";
import {
  InventoryQuantityLimitError,
  StockCommandConflictError,
} from "@polaris/domain/inventory/inventory";
import { InvalidUnitCostError } from "@polaris/domain/inventory/inventory-cost";
import { InvalidInventoryCountInputError } from "@polaris/domain/inventory/inventory-count";
import { InvalidReceiveStockInputError } from "@polaris/domain/inventory/receive-stock";
import { describe, expect, it, vi } from "vitest";
import type { TenantTransactionRunner } from "../tenant-request-context";
import {
  type ImportProductBatchDependencies,
  importProductBatch,
} from "./import-product-batch";

const identity = { organizationId: "org-1" };
const inTransaction = ((operation: (tx: unknown, id: unknown) => unknown) =>
  Promise.resolve(operation({}, identity))) as TenantTransactionRunner;

const row: ProductImportRowInput = {
  categoryId: "0199c2d0-0000-7000-8000-0000000000c1",
  description: null,
  initialStock: {
    commandId: "0199c2d0-0000-7000-8000-0000000000a1",
    quantity: 3,
    unitCost: "12.50",
  },
  listPrice: null,
  name: "Camiseta",
  productId: "0199c2d0-0000-7000-8000-0000000000b1",
  rowNumber: 2,
  variantId: "0199c2d0-0000-7000-8000-0000000000b2",
};

function setup({
  create = () =>
    Promise.resolve({ product: { id: row.productId }, repeated: false }),
  holders = [],
}: {
  create?: () => Promise<unknown>;
  holders?: string[];
} = {}) {
  const createProductWithOpeningStock = vi.fn(create);
  const dependencies = {
    createProductWithOpeningStock,
    creation: {},
    lockProductNameAndFindProducts: () => Promise.resolve(holders),
    organizationToday: () => Promise.resolve("2026-10-27"),
  } as unknown as ImportProductBatchDependencies;
  const run = (
    rows: ProductImportRowInput[],
    requestId: string | null = null
  ) => importProductBatch(inTransaction, rows, { requestId }, dependencies);
  return { createProductWithOpeningStock, run };
}

describe("a fault that belongs to one row", () => {
  const invalid = (field: string, reason: string) => ({
    field,
    reason,
    status: "invalid",
  });
  const conflict = { reason: "product_create_conflict", status: "conflict" };

  it.each([
    [new InvalidUnitCostError(), invalid("unitCost", "invalid_unit_cost")],
    [
      new InvalidReceiveStockInputError(),
      invalid("quantity", "invalid_quantity"),
    ],
    [
      new InvalidInventoryCountInputError(),
      invalid("quantity", "invalid_quantity"),
    ],
    [
      new InventoryQuantityLimitError(),
      invalid("quantity", "invalid_quantity"),
    ],
    [
      new ProductCategoryUnavailableError(),
      invalid("category", "product_category_unavailable"),
    ],
    [new ProductIdConflictError(), conflict],
    [new StockCommandConflictError(), conflict],
  ])("answers %s on the row, not on the call", async (error, refusal) => {
    const { run } = setup({ create: () => Promise.reject(error) });

    await expect(run([row])).resolves.toMatchObject({
      results: [{ ...refusal, rowNumber: 2 }],
    });
  });
});

describe("what a row hands to the creation", () => {
  it("keeps the category, the IDs the browser made and the request", async () => {
    const { createProductWithOpeningStock, run } = setup();

    await run([row], "0199c2d0-0000-7000-8000-0000000000d1");

    expect(createProductWithOpeningStock).toHaveBeenCalledExactlyOnceWith(
      {},
      identity,
      expect.objectContaining({
        categoryId: row.categoryId,
        productId: row.productId,
        requestId: "0199c2d0-0000-7000-8000-0000000000d1",
        variantId: row.variantId,
      }),
      {}
    );
  });

  it("takes the name held by its own product, in whatever case the ID was sent", async () => {
    // the database answers UUIDs in lower case
    const { createProductWithOpeningStock, run } = setup({
      holders: [row.productId],
    });

    await run([{ ...row, productId: row.productId.toUpperCase() }]);

    expect(createProductWithOpeningStock).toHaveBeenCalledOnce();
  });
});

describe("the limit of the plan", () => {
  it("tries no row after the refused one and answers each of them once", async () => {
    const { createProductWithOpeningStock, run } = setup({
      create: () =>
        Promise.reject(
          new EntitlementLimitReachedError("variants.active.max", 1)
        ),
    });

    const { results } = await run([row, { ...row, rowNumber: 3 }]);

    expect(results).toEqual([
      { rowNumber: 2, status: "limit_reached" },
      { rowNumber: 3, status: "limit_reached" },
    ]);
    expect(createProductWithOpeningStock).toHaveBeenCalledOnce();
  });
});
