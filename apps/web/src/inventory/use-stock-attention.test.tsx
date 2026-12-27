// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../lib/late-read-test-support";
import type { StockPage } from "./stock-list-model";
import { useStockAttention } from "./use-stock-attention";

type Kind = "unknown-cost" | "without-stock";

interface Deferred {
  promise: Promise<StockPage>;
  reject: (reason: unknown) => void;
  resolve: (page: StockPage) => void;
}

function deferred(): Deferred {
  let resolve: Deferred["resolve"] = () => undefined;
  let reject: Deferred["reject"] = () => undefined;
  const promise = new Promise<StockPage>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const reads: Record<Kind, Deferred[]> = {
  "unknown-cost": [],
  "without-stock": [],
};

const listBalances = vi.fn((input: { cost?: string; stock?: string }) => {
  const kind: Kind =
    input.stock === "without_stock" ? "without-stock" : "unknown-cost";
  const next = deferred();
  reads[kind].push(next);
  return next.promise;
});

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: { cost?: string; stock?: string }) =>
        listBalances(input),
    },
  },
}));

const currentChecks: Array<() => boolean> = [];

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(
    read: (signal: AbortSignal) => Promise<T>,
    options: { isCurrent: () => boolean }
  ) => {
    currentChecks.push(options.isCurrent);
    return read(new AbortController().signal);
  },
}));

const ORGANIZATION_ID = "org-1";

function entries(count: number): StockPage {
  return {
    entries: Array.from({ length: count }, (_, index) => ({
      id: `variant-${index}`,
    })) as unknown as InventoryBalanceEntryReadModel[],
    nextCursor: null,
  };
}

function settle(round: number, withoutStock: number, unknownCost: number) {
  reads["without-stock"][round]?.resolve(entries(withoutStock));
  reads["unknown-cost"][round]?.resolve(entries(unknownCost));
}

function texts(links: readonly { text: string }[]) {
  return links.map(({ text }) => text);
}

beforeEach(() => {
  reads["unknown-cost"] = [];
  reads["without-stock"] = [];
  currentChecks.length = 0;
  listBalances.mockClear();
});

afterEach(cleanup);

describe("useStockAttention", () => {
  it("says it answered only once the counts came or the read failed", async () => {
    const { rerender, result } = renderHook(
      ({ version }) => useStockAttention(ORGANIZATION_ID, true, version),
      { initialProps: { version: 0 } }
    );
    expect(result.current.answered).toBeUndefined();
    settle(0, 0, 0);
    await waitFor(() => expect(result.current.answered).toBe(true));
    expect(result.current.links).toEqual([]);

    rerender({ version: 1 });
    reads["without-stock"][1]?.reject(new Error("fora do ar"));
    await waitFor(() => expect(result.current.unavailable).toBe(true));
    expect(result.current.answered).toBe(true);
  });

  it("builds the links from the counts of both reads", async () => {
    const { result } = renderHook(() =>
      useStockAttention(ORGANIZATION_ID, true, 0)
    );
    expect(result.current).toEqual({ links: [], unavailable: false });
    expect(listBalances).toHaveBeenCalledTimes(2);
    expect(listBalances).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORGANIZATION_ID,
        stock: "without_stock",
      })
    );
    expect(listBalances).toHaveBeenCalledWith(
      expect.objectContaining({
        cost: "unknown",
        organizationId: ORGANIZATION_ID,
      })
    );

    settle(0, 3, 1);

    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "3 variantes sem saldo",
        "1 sem custo",
      ]);
    });
    expect(result.current.unavailable).toBe(false);
  });

  it("keeps the answer of the newest read when an older one arrives later", async () => {
    const { rerender, result } = renderHook(
      ({ version }) => useStockAttention(ORGANIZATION_ID, true, version),
      { initialProps: { version: 0 } }
    );
    rerender({ version: 1 });
    expect(listBalances).toHaveBeenCalledTimes(4);
    expect(currentChecks.map((isCurrent) => isCurrent())).toEqual([
      false,
      false,
      true,
      true,
    ]);

    settle(1, 2, 4);
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual([
        "2 variantes sem saldo",
        "4 sem custo",
      ]);
    });

    await settleLateRead(() => settle(0, 9, 8));

    expect(texts(result.current.links)).toEqual([
      "2 variantes sem saldo",
      "4 sem custo",
    ]);
    expect(result.current.unavailable).toBe(false);
  });

  it("flags a failed read as unavailable and clears the flag when it reads again", async () => {
    const { rerender, result } = renderHook(
      ({ version }) => useStockAttention(ORGANIZATION_ID, true, version),
      { initialProps: { version: 0 } }
    );

    reads["without-stock"][0]?.resolve(entries(1));
    reads["unknown-cost"][0]?.reject(new Error("read_failed"));
    await waitFor(() => {
      expect(result.current.unavailable).toBe(true);
    });
    expect(result.current.links).toEqual([]);

    rerender({ version: 1 });
    await waitFor(() => {
      expect(result.current.unavailable).toBe(false);
    });
    expect(result.current.links).toEqual([]);

    settle(1, 0, 5);
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual(["5 variantes sem custo"]);
    });
    expect(result.current.unavailable).toBe(false);
  });

  it("flags the failure of the without-stock read alone as unavailable and shows no link", async () => {
    const { result } = renderHook(() =>
      useStockAttention(ORGANIZATION_ID, true, 0)
    );

    reads["without-stock"][0]?.reject(new Error("read_failed"));
    reads["unknown-cost"][0]?.resolve(entries(4));
    await waitFor(() => {
      expect(result.current.unavailable).toBe(true);
    });
    expect(result.current.links).toEqual([]);
  });

  it("does not read while disabled and reads once enabled again", async () => {
    const { rerender, result } = renderHook(
      ({ enabled }) => useStockAttention(ORGANIZATION_ID, enabled, 0),
      { initialProps: { enabled: false } }
    );
    expect(listBalances).not.toHaveBeenCalled();
    expect(result.current).toEqual({ links: [], unavailable: false });

    rerender({ enabled: true });
    expect(listBalances).toHaveBeenCalledTimes(2);
    settle(0, 1, 0);
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual(["1 variante sem saldo"]);
    });

    rerender({ enabled: false });
    await waitFor(() => {
      expect(result.current).toEqual({ links: [], unavailable: false });
    });
    expect(listBalances).toHaveBeenCalledTimes(2);

    rerender({ enabled: true });
    expect(listBalances).toHaveBeenCalledTimes(4);
    expect(result.current).toEqual({ links: [], unavailable: false });

    settle(1, 0, 4);
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual(["4 variantes sem custo"]);
    });
    expect(result.current.unavailable).toBe(false);
  });

  it("ignores the failure of a read that is no longer the current one", async () => {
    const { rerender, result } = renderHook(
      ({ version }) => useStockAttention(ORGANIZATION_ID, true, version),
      { initialProps: { version: 0 } }
    );
    rerender({ version: 1 });

    settle(1, 0, 2);
    await waitFor(() => {
      expect(texts(result.current.links)).toEqual(["2 variantes sem custo"]);
    });

    await settleLateRead(() => {
      reads["without-stock"][0]?.resolve(entries(1));
      reads["unknown-cost"][0]?.reject(new Error("read_failed"));
    });

    expect(result.current.unavailable).toBe(false);
    expect(texts(result.current.links)).toEqual(["2 variantes sem custo"]);
  });
});
