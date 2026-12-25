import { describe, expect, it } from "vitest";
import { MONEY_TEXT_MAX_LENGTH, parseMoneyText } from "./sale-form-model";

describe("o campo de dinheiro com pontos de milhar", () => {
  it("não corta um valor acima do máximo: a recusa é a mesma do valor sem ponto", () => {
    const plain = "1000000000000000000,00";
    const dotted = "1.000.000.000.000.000.000,00";

    expect(dotted.slice(0, MONEY_TEXT_MAX_LENGTH)).toBe(dotted);
    expect(parseMoneyText(dotted.slice(0, MONEY_TEXT_MAX_LENGTH))).toEqual(
      parseMoneyText(plain)
    );
  });
});
