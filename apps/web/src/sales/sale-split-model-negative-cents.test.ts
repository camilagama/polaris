import { describe, expect, it } from "vitest";
import { fieldTextOfCents, moneyOfCents } from "./sale-split-model";

describe("centavos negativos viram texto de valor com o sinal na frente", () => {
  it("moneyOfCents escreve o sinal uma vez e os centavos sem sinal", () => {
    expect(moneyOfCents(-150n)).toBe("-1.50");
    expect(moneyOfCents(-5n)).toBe("-0.05");
    expect(moneyOfCents(-12_345n)).toBe("-123.45");
  });

  it("zero não leva sinal", () => {
    expect(moneyOfCents(0n)).toBe("0.00");
  });

  it("o texto do campo troca só o ponto pela vírgula", () => {
    expect(fieldTextOfCents(-150n)).toBe("-1,50");
    expect(fieldTextOfCents(150n)).toBe("1,50");
  });
});
