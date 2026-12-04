import { describe, expect, it } from "vitest";
import { goalShortfallText } from "./goal-model";

describe("goalShortfallText: o que faltou para o valor da meta", () => {
  it("em reais escreve a diferença como valor, com os centavos", () => {
    expect(
      goalShortfallText({
        achievedValue: "187.60",
        kind: "net_sales",
        target: "400.00",
      })
    ).toBe("R$ 212,40");
  });

  it("com resultado negativo a diferença passa do valor da meta", () => {
    expect(
      goalShortfallText({
        achievedValue: "-50.00",
        kind: "operating_result",
        target: "400.00",
      })
    ).toBe("R$ 450,00");
  });

  it("no número de vendas escreve a diferença como contagem", () => {
    expect(
      goalShortfallText({
        achievedValue: "7",
        kind: "sale_count",
        target: "10",
      })
    ).toBe("3");
    expect(
      goalShortfallText({
        achievedValue: "200",
        kind: "sale_count",
        target: "1500",
      })
    ).toBe("1.300");
  });

  it("sem valor atingido, falta o valor da meta inteiro", () => {
    expect(
      goalShortfallText({
        achievedValue: null,
        kind: "net_sales",
        target: "1000.00",
      })
    ).toBe("R$ 1.000,00");
  });
});
