import { describe, expect, it } from "vitest";
import { TODAY_LINE_WINDOW, TODAY_RANGE_LABEL } from "./home-kpi-cards";
import { TODAY_LINE_DAYS } from "./home-model";

describe("textos dos dias da linha de Vendas hoje", () => {
  it("a frase da dica segue TODAY_LINE_DAYS e diz 30 dias", () => {
    expect(TODAY_LINE_WINDOW).toBe(
      `Linha: os últimos ${TODAY_LINE_DAYS} dias.`
    );
    expect(TODAY_LINE_WINDOW).toBe("Linha: os últimos 30 dias.");
  });

  it("o rótulo do gráfico segue TODAY_LINE_DAYS e diz 30 dias", () => {
    expect(TODAY_RANGE_LABEL).toBe(
      `Vendas por dia, últimos ${TODAY_LINE_DAYS} dias`
    );
    expect(TODAY_RANGE_LABEL).toBe("Vendas por dia, últimos 30 dias");
  });
});
