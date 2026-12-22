import { describe, expect, it } from "vitest";
import { maskMoney, moneyParts } from "./hidden-values";

describe("o sinal de menos que o formatador escreve (U+2212)", () => {
  it("entra na máscara junto com o valor, sem deixar o sinal à vista", () => {
    expect(maskMoney("−R$ 12,00")).toBe("R$ ••••");
    expect(maskMoney("Saldo −R$ 1.234,56 hoje")).toBe("Saldo R$ •••• hoje");
  });

  it("fica dentro da parte de dinheiro ao cortar o texto", () => {
    expect(moneyParts("Saldo −R$ 12,00")).toEqual([
      { money: false, text: "Saldo " },
      { money: true, text: "−R$ 12,00" },
    ]);
  });
});

describe("o texto entre dois valores", () => {
  it("guarda um único caractere entre eles", () => {
    expect(moneyParts("R$ 1,00 R$ 2,00")).toEqual([
      { money: true, text: "R$ 1,00" },
      { money: false, text: " " },
      { money: true, text: "R$ 2,00" },
    ]);
    expect(moneyParts("R$ 1,00–R$ 2,00")).toEqual([
      { money: true, text: "R$ 1,00" },
      { money: false, text: "–" },
      { money: true, text: "R$ 2,00" },
    ]);
  });

  it("remonta o texto original juntando as partes", () => {
    const text = "De R$ 1,00 a R$ 2,00 e R$ 3,00 R$ 4,00.";
    expect(
      moneyParts(text)
        .map((part) => part.text)
        .join("")
    ).toBe(text);
  });
});
