import { describe, expect, it } from "vitest";
import {
  editStockField,
  startStockCommand,
  stockSummary,
  validateStockDraft,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Camiseta Polaris",
  quantity: 3,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul / M",
  version: 3,
};

function writeOff(quantity: string) {
  let state = startStockCommand("write_off", target, "2026-10-13");
  state = editStockField(state, "quantity", quantity);
  state = editStockField(state, "reasonCode", "damaged");
  return validateStockDraft(state.draft, state.target, state.today);
}

describe("a write-off next to the balance", () => {
  it("takes a write-off of the whole balance, which leaves the variant at 0", () => {
    const { body, issues } = writeOff("3");
    expect(issues).toEqual([]);
    expect(body).toMatchObject({ action: "write_off", quantity: 3 });
    if (!body) {
      throw new Error("expected a valid body");
    }
    const lines = stockSummary(body, target);
    expect(lines.find((line) => line.label === "Saldo depois")?.value).toBe(
      "0 unidades (hoje 3)"
    );
  });

  it("refuses one unit more than the balance, with the balance in the sentence", () => {
    const { body, issues } = writeOff("4");
    expect(body).toBeNull();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      field: "quantity",
      message:
        "A baixa não pode ser maior que o saldo exibido (3). Se o saldo mudou, atualize a lista.",
    });
  });
});
