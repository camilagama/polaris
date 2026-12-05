import { describe, expect, it } from "vitest";
import { clearSaleConsequenceText } from "./sale-count-text";

describe("clearSaleConsequenceText", () => {
  it.each([
    [{ lines: 1, units: 1 }, "Isso tira da venda 1 linha e 1 unidade."],
    [{ lines: 3, units: 8 }, "Isso tira da venda 3 linhas e 8 unidades."],
    [{ lines: 1, units: 8 }, "Isso tira da venda 1 linha e 8 unidades."],
    [{ lines: 3, units: 1 }, "Isso tira da venda 3 linhas e 1 unidade."],
    [{ lines: 0, units: 0 }, "Isso tira da venda 0 linhas e 0 unidades."],
    [
      { lines: 1250, units: 2000 },
      "Isso tira da venda 1.250 linhas e 2.000 unidades.",
    ],
  ])("says %j", (count, text) => {
    expect(clearSaleConsequenceText(count)).toBe(text);
  });
});
