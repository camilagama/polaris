// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StockPage } from "./stock-list-model";
import { useStockAttention } from "./use-stock-attention";

type Kind = "low-stock" | "unknown-cost" | "without-stock";
type Answer = StockPage | Error;

const answers = vi.hoisted(() => ({
  "low-stock": null as unknown,
  "unknown-cost": null as unknown,
  "without-stock": null as unknown,
}));

const listBalances = vi.fn((input: { cost?: string; stock?: string }) => {
  let kind: Kind = "unknown-cost";
  if (input.stock === "without_stock") {
    kind = "without-stock";
  } else if (input.stock === "low") {
    kind = "low-stock";
  }
  const given = answers[kind] as Answer;
  return given instanceof Error
    ? Promise.reject(given)
    : Promise.resolve(given);
});

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: { cost?: string; stock?: string }) =>
        listBalances(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

const ORGANIZATION_ID = "org-1";

function entries(count: number, nextCursor: string | null = null): StockPage {
  return {
    entries: Array.from({ length: count }, (_, index) => ({
      id: `variant-${index}`,
    })) as unknown as InventoryBalanceEntryReadModel[],
    nextCursor,
  };
}

function answer(withoutStock: Answer, lowStock: Answer, unknownCost: Answer) {
  answers["without-stock"] = withoutStock;
  answers["low-stock"] = lowStock;
  answers["unknown-cost"] = unknownCost;
}

const texts = (links: readonly { text: string }[]) =>
  links.map(({ text }) => text);

const stocksAsked = () =>
  listBalances.mock.calls.map(([input]) => input.stock ?? "cost");

beforeEach(() => {
  listBalances.mockClear();
  answer(entries(0), entries(0), entries(0));
});

afterEach(cleanup);

describe("useStockAttention e a leitura do saldo baixo", () => {
  it("com o aviso desligado não faz leitura nova: só as duas de hoje", async () => {
    answer(entries(2), entries(9), entries(1));
    const { result } = renderHook(() =>
      useStockAttention(ORGANIZATION_ID, true, 0)
    );
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "2 variantes sem saldo",
        "1 sem custo",
      ]);
    });
    expect(listBalances).toHaveBeenCalledTimes(2);
    expect(stocksAsked()).not.toContain("low");
  });

  it("com o aviso ligado lê o filtro baixo e põe o link entre sem saldo e sem custo", async () => {
    answer(entries(2), entries(3), entries(1));
    const { result } = renderHook(() =>
      useStockAttention(ORGANIZATION_ID, true, 0, 5)
    );
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "2 variantes sem saldo",
        "3 com saldo baixo",
        "1 sem custo",
      ]);
    });
    expect(listBalances).toHaveBeenCalledTimes(3);
    expect(listBalances).toHaveBeenCalledWith({
      limit: 100,
      organizationId: ORGANIZATION_ID,
      productStatus: "active",
      stock: "low",
    });
    expect(result.current.unavailable).toBe(false);
  });

  it("a página cheia do baixo diz '100 ou mais'", async () => {
    answer(entries(0), entries(100, "next"), entries(0));
    const { result } = renderHook(() =>
      useStockAttention(ORGANIZATION_ID, true, 0, 5)
    );
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "100 ou mais variantes com saldo baixo",
      ]);
    });
  });

  it("sem variante baixa a faixa é a de hoje", async () => {
    answer(entries(1), entries(0), entries(0));
    const { result } = renderHook(() =>
      useStockAttention(ORGANIZATION_ID, true, 0, 5)
    );
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual(["1 variante sem saldo"]);
    });
  });

  it("a leitura do baixo que falha diz 'indisponível', não que nada precisa de ação", async () => {
    answer(entries(0), new Error("falhou"), entries(0));
    const { result } = renderHook(() =>
      useStockAttention(ORGANIZATION_ID, true, 0, 5)
    );
    await waitFor(() => {
      expect(result.current.unavailable).toBe(true);
    });
    expect(result.current.links).toEqual([]);
  });

  it("sem conexão não lê nada, com o aviso ligado ou não", () => {
    renderHook(() => useStockAttention(ORGANIZATION_ID, false, 0, 5));
    expect(listBalances).not.toHaveBeenCalled();
  });

  it("o aviso que liga depois relê a faixa e passa a contar o baixo", async () => {
    answer(entries(1), entries(4), entries(0));
    const { rerender, result } = renderHook(
      ({ low }) => useStockAttention(ORGANIZATION_ID, true, 0, low ? 5 : null),
      { initialProps: { low: false } }
    );
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual(["1 variante sem saldo"]);
    });
    rerender({ low: true });
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "1 variante sem saldo",
        "4 com saldo baixo",
      ]);
    });
  });

  it("o aviso que desliga tira o link de baixo na hora, sem esperar a releitura", async () => {
    answer(entries(1), entries(4), entries(0));
    const { rerender, result } = renderHook(
      ({ low }) => useStockAttention(ORGANIZATION_ID, true, 0, low ? 5 : null),
      { initialProps: { low: true } }
    );
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "1 variante sem saldo",
        "4 com saldo baixo",
      ]);
    });
    rerender({ low: false });
    expect(texts(result.current.links)).toEqual(["1 variante sem saldo"]);
  });
});
