import { describe, expect, it } from "vitest";
import {
  type ImportPreview,
  previewImport,
  VALUE_TOO_LONG,
} from "./product-import-rows";
import { COST_TEXT_TOO_LARGE } from "../inventory/stock-command-model";
import { PRICE_INVALID, QUANTITY_INVALID } from "./product-opening-model";

const HEADER = "Nome;Preço de tabela;Quantidade;Custo de cada unidade";

function refusedErrors(digits: number) {
  const cell = "1".repeat(digits);
  const result: ImportPreview = previewImport(
    new TextEncoder().encode(`${HEADER}\nCaneca;${cell};${cell};${cell}\n`),
    []
  );
  if (result.kind !== "ok") {
    throw new Error(`expected a preview, got ${result.problem}`);
  }
  return result.refused.map((row) => row.errors);
}

describe("how long a price, quantity or cost cell may be", () => {
  it("judges a cell of 64 characters by what it says and refuses one of 65 as too long, in all three columns", () => {
    expect(refusedErrors(64)).toEqual([
      [
        { column: "listPrice", message: PRICE_INVALID },
        { column: "quantity", message: QUANTITY_INVALID },
        { column: "unitCost", message: COST_TEXT_TOO_LARGE },
      ],
    ]);
    expect(refusedErrors(65)).toEqual([
      [
        { column: "listPrice", message: VALUE_TOO_LONG },
        { column: "quantity", message: VALUE_TOO_LONG },
        { column: "unitCost", message: VALUE_TOO_LONG },
      ],
    ]);
  });
});

describe("a cell past the last column of the header", () => {
  it("does not refuse the row when that cell holds only spaces", () => {
    const result = previewImport(
      new TextEncoder().encode(`${HEADER}\nCaneca;10,00;1;5,00;   \n`),
      []
    );
    if (result.kind !== "ok") {
      throw new Error(`expected a preview, got ${result.problem}`);
    }

    expect(result.refused).toEqual([]);
    expect(result.ready.map((row) => row.name)).toEqual(["Caneca"]);
  });
});
