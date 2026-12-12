import { describe, expect, it } from "vitest";
import { COST_INVALID } from "../catalog/product-opening-model";
import {
  COST_DECIMAL_PLACES,
  COST_TEXT_INVALID,
  editStockField,
  mapStockError,
  startStockCommand,
  validateStockDraft,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const FIELD_TEXT =
  "Use um valor em reais, com até 6 casas decimais. Ex.: 12,34.";
const SERVER_TEXT =
  "Informe o custo de cada unidade em reais, com até 6 casas decimais.";
const PLACES_PHRASE = `${COST_DECIMAL_PLACES} casas decimais`;

const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Camiseta Polaris",
  quantity: 5,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul / M",
  version: 3,
};

function fieldMessageFor(unitCost: string): string | undefined {
  let state = startStockCommand("receive", target, "2026-12-12");
  state = editStockField(state, "quantity", "1");
  state = editStockField(state, "unitCost", unitCost);
  return validateStockDraft(state.draft, state.target, state.today).issues.find(
    (issue) => issue.field === "unitCost"
  )?.message;
}

describe("the cost texts say the decimal places the rule allows", () => {
  it("keeps the rule at 6 places", () => {
    expect(COST_DECIMAL_PLACES).toBe(6);
  });

  it("the Estoque field message is the literal text and names the places", () => {
    const message = fieldMessageFor("1,2345678");
    expect(message).toBe(FIELD_TEXT);
    expect(message).toContain(PLACES_PHRASE);
  });

  it("the server refusal message is the literal text and names the places", () => {
    const failure = mapStockError("receive", {
      code: "BAD_REQUEST",
      data: { reason: "invalid_unit_cost" },
    });
    expect(failure.message).toBe(SERVER_TEXT);
    expect(failure.message).toContain(PLACES_PHRASE);
  });

  it("the new product cost text is the same literal text and names the places", () => {
    expect(COST_INVALID).toBe(FIELD_TEXT);
    expect(COST_INVALID).toBe(COST_TEXT_INVALID);
    expect(COST_INVALID).toContain(PLACES_PHRASE);
  });
});
