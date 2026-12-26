import { describe, expect, it } from "vitest";
import {
  defaultStockFilters,
  initialStockListState,
  type StockFilters,
  stockEmptyMessage,
  stockListView,
  stockLoaded,
} from "./stock-list-model";

const FILTERED = "Nenhuma variante encontrada para “azul” com estes filtros.";

const NARROWING: ReadonlyArray<readonly [string, Partial<StockFilters>]> = [
  ["Com saldo", { stock: "with_stock" }],
  ["Baixo", { stock: "low" }],
  ["Sem saldo", { stock: "without_stock" }],
  ["sem custo", { unknownCost: true }],
  ["sem custo e Sem saldo", { stock: "without_stock", unknownCost: true }],
];

function searched(overrides: Partial<StockFilters>): StockFilters {
  return { ...defaultStockFilters, query: " azul ", ...overrides };
}

describe("a frase do Estoque sem resultado", () => {
  it.each(NARROWING)(
    "busca com o filtro %s diz que há filtros, com o texto aparado",
    (_name, overrides) => {
      expect(stockEmptyMessage(searched(overrides))).toBe(FILTERED);
    }
  );

  it("busca sem filtro continua como era, com ou sem os arquivados", () => {
    const plain = "Nenhuma variante com “azul”.";
    expect(stockEmptyMessage(searched({}))).toBe(plain);
    expect(stockEmptyMessage(searched({ includeArchived: true }))).toBe(plain);
    expect(stockEmptyMessage(searched({}), true)).toBe(plain);
  });

  it("sem conexão, a frase de sem custo vem antes da frase com filtros", () => {
    expect(
      stockEmptyMessage(searched({ stock: "low", unknownCost: true }), true)
    ).toBe("Sem conexão. A lista de variantes sem custo não carrega agora.");
  });

  it("sem conexão, busca com filtro de saldo também diz que há filtros", () => {
    expect(stockEmptyMessage(searched({ stock: "with_stock" }), true)).toBe(
      FILTERED
    );
  });

  it("Com saldo vazio, sem busca, não cita um botão que não está na tela", () => {
    expect(
      stockEmptyMessage({
        ...defaultStockFilters,
        query: "   ",
        stock: "with_stock",
      })
    ).toBe(
      "Nenhuma variante com saldo. Tire o filtro para ver as variantes e dar entrada no estoque."
    );
  });

  it("a frase com filtros vem dos filtros da resposta na tela", () => {
    const state = stockLoaded(
      initialStockListState(),
      { entries: [], nextCursor: null },
      "k",
      searched({ stock: "low" })
    );
    expect(stockListView(state, defaultStockFilters)).toMatchObject({
      kind: "empty",
      message: FILTERED,
    });
  });
});
