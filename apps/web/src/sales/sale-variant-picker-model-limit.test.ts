import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  PICKER_RESULT_LIMIT,
  pickerView,
  variantSearchRequest,
} from "./sale-variant-picker-model";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";

function entry(n: number): InventoryBalanceEntryReadModel {
  return {
    isDefaultVariant: false,
    listPrice: null,
    movingAverageCost: "12.340000",
    productId: "11111111-1111-4111-8111-111111111111",
    productName: "Camiseta Polaris",
    productStatus: "active",
    quantity: 3,
    sku: `CAM-${n}`,
    updatedAt: "2026-10-09T12:00:00.000Z",
    values: [{ optionName: "size", optionValueName: `T${n}` }],
    variantId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    version: 2,
  };
}

describe("o limite de variantes da busca da Nova venda", () => {
  it("a busca pede 20 variantes, com texto, sem texto e com a capa", () => {
    expect(PICKER_RESULT_LIMIT).toBe(20);
    expect(variantSearchRequest(organizationId, "").limit).toBe(20);
    expect(variantSearchRequest(organizationId, " azul ").limit).toBe(20);
    expect(variantSearchRequest(organizationId, "azul", true).limit).toBe(20);
  });

  it("quando há mais, a pessoa lê o número que a busca trouxe", () => {
    const view = pickerView(
      { status: "ready", value: { entries: [entry(1), entry(2)], more: true } },
      ""
    );
    expect(view).toMatchObject({
      hint: "Mostrando as primeiras 20 variantes. Digite para refinar a busca.",
      kind: "ready",
    });
  });
});
