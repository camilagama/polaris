import { describe, expect, it } from "vitest";
import {
  editStockField,
  startStockCommand,
  validateStockDraft,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const MAX = 2_147_483_647;
const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Camiseta Polaris",
  quantity: MAX - 5,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul / M",
  version: 3,
};

function receive(quantity: string) {
  let state = startStockCommand("receive", target, "2026-10-13");
  state = editStockField(state, "quantity", quantity);
  state = editStockField(state, "unitCost", "12,50");
  return validateStockDraft(state.draft, state.target, state.today);
}

describe("a receipt next to the stock limit", () => {
  it("takes the receipt that brings the balance exactly to the limit", () => {
    const { body, issues } = receive("5");
    expect(issues).toEqual([]);
    expect(body).toMatchObject({ action: "receive", quantity: 5 });
  });

  it("refuses one unit more, with the limit and the current balance in the sentence", () => {
    const { body, issues } = receive("6");
    expect(body).toBeNull();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      field: "quantity",
      message:
        "O saldo não pode passar de 2.147.483.647 unidades. O saldo atual é 2.147.483.642.",
    });
  });
});
