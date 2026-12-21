import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { isLowStock } from "../lib/low-stock";
import { stockFields } from "./stock-filters";
import {
  defaultStockFilters,
  initialStockListState,
  readStockLinkFilters,
  STOCK_FILTERS,
  stockEmptyMessage,
  stockFilterChoices,
  stockListRequest,
  stockListView,
  stockLoaded,
  stockRows,
} from "./stock-list-model";

const ORGANIZATION = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";

function entry(quantity: number): InventoryBalanceEntryReadModel {
  return {
    isDefaultVariant: true,
    listPrice: null,
    movingAverageCost: "12.340000",
    productId: "11111111-1111-4111-8111-111111111111",
    productName: "Camiseta Polaris",
    productStatus: "active",
    quantity,
    sku: null,
    updatedAt: "2026-10-09T12:00:00.000Z",
    values: [],
    variantId: `00000000-0000-4000-8000-${String(quantity).padStart(12, "0")}`,
    version: 1,
  };
}

const tones = (threshold: number | null, quantities: number[]) =>
  stockRows(quantities.map(entry), false, threshold).map((row) => row.tone);

describe("o selo Baixo da linha (AC-CF4-2)", () => {
  it("com o limite 3: 0 é só Sem saldo, 1 e 3 são Baixo, 4 não", () => {
    expect(tones(3, [0, 1, 3, 4])).toEqual(["empty", "baixo", "baixo", "ok"]);
  });

  it("o saldo igual ao limite é baixo (<=), o seguinte não", () => {
    expect(isLowStock(3, 3)).toBe(true);
    expect(isLowStock(4, 3)).toBe(false);
  });

  it("o zero nunca é baixo, nem com o limite mais alto", () => {
    expect(isLowStock(0, 9999)).toBe(false);
    expect(tones(9999, [0])).toEqual(["empty"]);
  });

  it("limite 1: só o saldo 1 é baixo", () => {
    expect(tones(1, [0, 1, 2])).toEqual(["empty", "baixo", "ok"]);
  });

  it("aviso desligado ou ainda não lido: nenhuma linha é baixo, igual a hoje (AC-CF4-1)", () => {
    expect(tones(null, [0, 1, 3, 4])).toEqual(["empty", "ok", "ok", "ok"]);
    expect(stockRows([entry(1), entry(0)]).map((row) => row.tone)).toEqual([
      "ok",
      "empty",
    ]);
  });

  it("a vista da lista leva o limite às linhas", () => {
    const state = stockLoaded(
      initialStockListState(),
      { entries: [entry(2), entry(5)], nextCursor: null },
      "k",
      null
    );
    const toneList = (threshold: number | null) => {
      const view = stockListView(state, defaultStockFilters, false, threshold);
      return view.kind === "ready" ? view.rows.map((row) => row.tone) : [];
    };
    expect(toneList(3)).toEqual(["baixo", "ok"]);
    expect(toneList(null)).toEqual(["ok", "ok"]);
  });
});

describe("o filtro Baixo (AC-CF4-3)", () => {
  const labels = (threshold: number | null) =>
    stockFilterChoices(threshold).map(([, label]) => label);

  it("com o aviso ligado a faixa é Todas, Com saldo, Baixo, Sem saldo", () => {
    expect(labels(3)).toEqual(["Todas", "Com saldo", "Baixo", "Sem saldo"]);
    expect(STOCK_FILTERS.map(([, label]) => label)).toEqual(labels(3));
  });

  it("com o aviso desligado ou não lido são as 3 opções de hoje", () => {
    expect(labels(null)).toEqual(["Todas", "Com saldo", "Sem saldo"]);
  });

  it("o campo Saldo da barra só lista Baixo com o aviso ligado", () => {
    const options = (threshold?: number | null) => {
      const field = stockFields(false, threshold).find(
        (item) => item.id === "balance"
      );
      return field?.type === "select"
        ? field.options.map((option) => option.label)
        : [];
    };
    expect(options(3)).toEqual(["Com saldo", "Baixo", "Sem saldo"]);
    expect(options(null)).toEqual(["Com saldo", "Sem saldo"]);
    expect(options()).toEqual(["Com saldo", "Sem saldo"]);
  });

  it("o pedido ao servidor leva stock low", () => {
    expect(
      stockListRequest(
        ORGANIZATION,
        { ...defaultStockFilters, stock: "low" },
        null
      )
    ).toMatchObject({ stock: "low" });
  });

  it("/inventory?filtro=saldo-baixo abre a lista filtrada só com o aviso ligado", () => {
    expect(readStockLinkFilters("?filtro=saldo-baixo", 3)).toEqual({
      stock: "low",
      unknownCost: false,
    });
    expect(readStockLinkFilters("?filtro=saldo-baixo", null)).toEqual({
      stock: "all",
      unknownCost: false,
    });
    expect(readStockLinkFilters("?filtro=saldo-baixo")).toEqual({
      stock: "all",
      unknownCost: false,
    });
  });

  it("os endereços de hoje seguem iguais com e sem limite", () => {
    for (const threshold of [null, 3]) {
      expect(readStockLinkFilters("?filtro=sem-saldo", threshold)).toEqual({
        stock: "without_stock",
        unknownCost: false,
      });
      expect(readStockLinkFilters("?filtro=sem-custo", threshold)).toEqual({
        stock: "all",
        unknownCost: true,
      });
      expect(readStockLinkFilters("?filtro=qualquer", threshold)).toEqual({
        stock: "all",
        unknownCost: false,
      });
    }
  });

  it("a lista filtrada sem resultado diz que nenhuma variante está baixa", () => {
    expect(stockEmptyMessage({ ...defaultStockFilters, stock: "low" })).toBe(
      "Nenhuma variante com saldo baixo."
    );
  });
});
