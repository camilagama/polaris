import { describe, expect, it } from "vitest";
import {
  editStockField,
  MAX_COST_TEXT_LENGTH,
  parseUnitCost,
  type StockAction,
  startStockCommand,
  validateStockDraft,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const target: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Bolsa de couro",
  quantity: 5,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul",
  version: 3,
};

function check(action: StockAction, fields: Record<string, string>) {
  let state = startStockCommand(action, target, "2026-12-25");
  for (const [field, value] of Object.entries(fields)) {
    state = editStockField(state, field as never, value);
  }
  return validateStockDraft(state.draft, state.target, state.today);
}

describe("ponto de milhar com vírgula no custo do estoque", () => {
  it.each([
    ["1.250,00", "1250.00"],
    ["12.345,678", "12345.678"],
    [" 1.234.567,123456 ", "1234567.123456"],
  ])("a entrada aceita %j e manda %s", (unitCost, sent) => {
    const { body, issues } = check("receive", { quantity: "1", unitCost });

    expect(issues).toEqual([]);
    expect(body).toMatchObject({ unitCost: sent });
  });

  it.each([
    ["cost", {}],
    ["count", { physicalQuantity: "4" }],
  ] as const)("em %s o custo 1.250,00 vai como 1250.00", (action, fields) => {
    const { body, issues } = check(action, {
      ...fields,
      valuationUnitCost: "1.250,00",
    });

    expect(issues).toEqual([]);
    expect(body).toMatchObject({ valuationUnitCost: "1250.00" });
  });

  it("sem vírgula nada muda: 1.250 é um real e vinte e cinco, 1.234.567 é recusado", () => {
    expect(parseUnitCost("1.250")).toEqual({ kind: "ok", value: "1.250" });
    expect(parseUnitCost("1.234.567")).toEqual({
      kind: "thousands_separator",
    });
  });

  it.each(["0.125,5", "001.250,00"])(
    "%s não é milhar e segue com a frase do ponto",
    (text) => {
      expect(parseUnitCost(text).kind).toBe("thousands_separator");
    }
  );

  it.each(["12.50,00", "R$ 1.250,00", "1,250.00", "1.250,1234567"])(
    "continua recusando %s",
    (text) => {
      expect(parseUnitCost(text).kind).toBe("invalid");
    }
  );

  it("acima do máximo, com ou sem ponto, a recusa é a mesma e o texto cabe no campo", () => {
    const plain = "1000000000000000000,000001";
    const dotted = "1.000.000.000.000.000.000,000001";

    expect(parseUnitCost(plain)).toEqual({ kind: "too_large" });
    expect(parseUnitCost(dotted)).toEqual({ kind: "too_large" });
    expect(dotted.length).toBeLessThanOrEqual(MAX_COST_TEXT_LENGTH);
  });
});
