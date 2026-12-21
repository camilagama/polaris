import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { filterLocalStockEntries } from "./local-stock-entries";

const entry = (quantity: number): InventoryBalanceEntryReadModel => ({
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: null,
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta",
  productStatus: "active",
  quantity,
  sku: null,
  updatedAt: null,
  values: [],
  variantId: `00000000-0000-4000-8000-${String(quantity).padStart(12, "0")}`,
  version: 1,
});

const ENTRIES = [0, 1, 3, 4, 10].map(entry);
const lowQuantities = (lowStockThreshold: number | null | undefined) =>
  filterLocalStockEntries(ENTRIES, {
    productStatus: "active",
    stock: "low",
    ...(lowStockThreshold === undefined ? {} : { lowStockThreshold }),
  }).entries.map((row) => row.quantity);

describe("o filtro Baixo sem conexão (AC-CF4-4)", () => {
  it("usa o limite que o aparelho leu: mais que zero e até o limite", () => {
    expect(lowQuantities(3)).toEqual([1, 3]);
    expect(lowQuantities(1)).toEqual([1]);
  });

  it("nunca lido ou desligado: não lista nada como baixo, nem o saldo zero", () => {
    expect(lowQuantities(null)).toEqual([]);
    expect(lowQuantities(undefined)).toEqual([]);
  });

  it("os outros filtros não mudam com o limite", () => {
    const quantities = (stock: "all" | "with_stock" | "without_stock") =>
      filterLocalStockEntries(ENTRIES, {
        lowStockThreshold: 3,
        productStatus: "active",
        stock,
      }).entries.map((row) => row.quantity);
    expect(quantities("all")).toEqual([0, 1, 3, 4, 10]);
    expect(quantities("with_stock")).toEqual([1, 3, 4, 10]);
    expect(quantities("without_stock")).toEqual([0]);
  });
});
