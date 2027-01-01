import { describe, expect, it } from "vitest";
import {
  editStockField,
  parseUnitCost,
  reviewStock,
  type StockAction,
  startStockCommand,
  visibleStockIssues,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const PHRASE = "Digite sem ponto de milhar. Ex.: 1234,50.";

const target: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Bolsa de couro",
  quantity: 5,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul",
  version: 3,
};

function reviewed(action: StockAction, fields: Record<string, string>) {
  // a receive on units of unknown cost is blocked: it opens on an item whose cost is known
  let state = startStockCommand(
    action,
    action === "receive" ? { ...target, movingAverageCost: "10.00" } : target,
    "2026-12-25"
  );
  for (const [field, value] of Object.entries(fields)) {
    state = editStockField(state, field as never, value);
  }
  return reviewStock(state);
}

describe("custo com ponto de milhar e sem vírgula", () => {
  it.each(["4.500", "1.250", "1.234", "12.345", " 4.500 ", "999.999"])(
    "recusa %j como separador de milhar",
    (text) => {
      expect(parseUnitCost(text)).toEqual({ kind: "thousands_separator" });
    }
  );

  it.each([
    ["0.125", "0.125"],
    ["12.34", "12.34"],
    ["12,34", "12.34"],
    ["12,345", "12.345"],
    ["1,234567", "1.234567"],
    ["4500", "4500"],
    ["4500,00", "4500.00"],
    ["4.500,00", "4500.00"],
    ["1234.567", "1234.567"],
    ["01.250", "1.250"],
  ])("segue aceitando %s como %s", (text, value) => {
    expect(parseUnitCost(text)).toEqual({ kind: "ok", value });
  });

  it.each<[StockAction, string, Record<string, string>]>([
    ["receive", "unitCost", {}],
    ["cost", "valuationUnitCost", {}],
    ["count", "valuationUnitCost", { physicalQuantity: "4" }],
  ])(
    "em %s, 4.500 diz a frase no campo e não avança",
    (action, field, rest) => {
      const state = reviewed(action, { ...rest, [field]: "4.500" });

      expect(state.step).toBe("editing");
      expect(visibleStockIssues(state)).toEqual([
        { empty: false, field, message: PHRASE },
      ]);
    }
  );
});
