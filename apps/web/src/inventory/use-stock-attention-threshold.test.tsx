// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StockPage } from "./stock-list-model";
import { useStockAttention } from "./use-stock-attention";

const lowAnswer = vi.hoisted(() => ({ count: 0 }));

const listBalances = vi.fn((input: { stock?: string }) => {
  const count = input.stock === "low" ? lowAnswer.count : 0;
  return Promise.resolve({
    entries: Array.from({ length: count }, (_, index) => ({
      id: `variant-${index}`,
    })) as unknown as InventoryBalanceEntryReadModel[],
    nextCursor: null,
  } satisfies StockPage);
});

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: { stock?: string }) => listBalances(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

const ORGANIZATION_ID = "org-1";

const lowReads = () =>
  listBalances.mock.calls.filter(([input]) => input.stock === "low").length;

const texts = (links: readonly { text: string }[]) =>
  links.map(({ text }) => text);

beforeEach(() => {
  listBalances.mockClear();
  lowAnswer.count = 0;
});

afterEach(cleanup);

describe("useStockAttention e o limite do saldo baixo", () => {
  it("o limite que muda com o aviso ligado relê o baixo e mostra a contagem nova", async () => {
    lowAnswer.count = 3;
    const { rerender, result } = renderHook(
      ({ threshold }) => useStockAttention(ORGANIZATION_ID, true, 0, threshold),
      { initialProps: { threshold: 5 as number | null } }
    );
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "3 variantes com saldo baixo",
      ]);
    });
    expect(lowReads()).toBe(1);

    lowAnswer.count = 7;
    rerender({ threshold: 10 });
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "7 variantes com saldo baixo",
      ]);
    });
    expect(lowReads()).toBe(2);
  });

  it("o mesmo limite não relê nada", async () => {
    lowAnswer.count = 3;
    const { rerender, result } = renderHook(
      ({ threshold }) => useStockAttention(ORGANIZATION_ID, true, 0, threshold),
      { initialProps: { threshold: 5 as number | null } }
    );
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "3 variantes com saldo baixo",
      ]);
    });
    const reads = listBalances.mock.calls.length;

    rerender({ threshold: 5 });
    await Promise.resolve();
    expect(listBalances).toHaveBeenCalledTimes(reads);
    expect(lowReads()).toBe(1);
  });

  it("com o aviso desligado não lê o baixo, mesmo se o resto mudar", async () => {
    lowAnswer.count = 3;
    const { rerender, result } = renderHook(
      ({ version }) => useStockAttention(ORGANIZATION_ID, true, version, null),
      { initialProps: { version: 0 } }
    );
    await waitFor(() => {
      expect(listBalances).toHaveBeenCalledTimes(2);
    });
    rerender({ version: 1 });
    await waitFor(() => {
      expect(listBalances).toHaveBeenCalledTimes(4);
    });
    expect(lowReads()).toBe(0);
    expect(result.current.links).toEqual([]);
  });
});
