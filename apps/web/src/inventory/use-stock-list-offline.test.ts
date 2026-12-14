// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import type { StockPage } from "./stock-list-model";
import { useStockList } from "./use-stock-list";

const listBalances = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: (input: unknown) => listBalances(input) },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: () => Promise<T>) => read(),
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => false,
}));
vi.mock("../lib/use-debounced-value", () => ({
  useDebouncedValue: <T>(value: T) => value,
}));

const readLocalCatalog = vi.fn();
const localStockEntries = vi.fn();
vi.mock("../offline/local-stock-entries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../offline/local-stock-entries")>()),
  localStockEntries: (rows: unknown) => localStockEntries(rows),
  readLocalCatalog: (...args: unknown[]) => readLocalCatalog(...args),
}));

/** One object for every render: the hook reads again whenever its writer or outbox changes. */
const local = {
  dataVersion: 0,
  online: false,
  runtime: {},
  stores: { outbox: {}, writer: {} },
} as unknown as LocalWorkspace;

function entry(
  name: string,
  productStatus: "active" | "archived" = "active"
): InventoryBalanceEntryReadModel {
  return {
    productName: name,
    productStatus,
    quantity: 3,
    values: [],
    variantId: `variante-${name}`,
  } as unknown as InventoryBalanceEntryReadModel;
}

const DEVICE = [
  entry("Camiseta"),
  entry("Calça"),
  entry("Boné antigo", "archived"),
];

const namesOf = (rows: readonly InventoryBalanceEntryReadModel[]) =>
  rows.map(({ productName }) => productName);

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

afterEach(cleanup);

beforeEach(() => {
  listBalances.mockReset();
  listBalances.mockRejectedValue(new Error("sem conexão"));
  readLocalCatalog.mockReset();
  readLocalCatalog.mockResolvedValue({ rows: "do aparelho" });
  localStockEntries.mockReset();
  localStockEntries.mockReturnValue(DEVICE);
});

describe("useStockList sem conexão (cópia do aparelho)", () => {
  it("lists the device's active variants and never asks the server, even at data version 0", async () => {
    const { result } = renderHook(() => useStockList("org", local));

    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    expect(readLocalCatalog).toHaveBeenCalledTimes(1);
    expect(listBalances).not.toHaveBeenCalled();
    expect(namesOf(result.current.state.entries)).toEqual([
      "Camiseta",
      "Calça",
    ]);
    expect(result.current.state.nextCursor).toBeNull();
  });

  it("shows the archived variants too when the filter asks for them", async () => {
    const { result } = renderHook(() => useStockList("org", local));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    expect(namesOf(result.current.state.entries)).not.toContain("Boné antigo");

    act(() => {
      result.current.setFilters({ includeArchived: true });
    });

    await waitFor(() =>
      expect(result.current.state.listKey).toContain('"includeArchived":true')
    );
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    expect(readLocalCatalog).toHaveBeenCalledTimes(2);
    expect(namesOf(result.current.state.entries)).toEqual([
      "Camiseta",
      "Calça",
      "Boné antigo",
    ]);
  });

  it("searches the device by the first 100 characters only, like the server request", async () => {
    const longName = "a".repeat(100);
    localStockEntries.mockReturnValue([entry(longName), entry("Calça")]);
    const { result } = renderHook(() => useStockList("org", local));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    act(() => {
      result.current.setFilters({ query: `${longName}${"b".repeat(50)}` });
    });

    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual([longName])
    );
  });

  it("lists nothing for «Sem custo»: the device never holds the cost", async () => {
    const { result } = renderHook(() => useStockList("org", local));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    act(() => {
      result.current.setFilters({ unknownCost: true });
    });

    await waitFor(() =>
      expect(result.current.state.listKey).toContain('"unknownCost":true')
    );
    expect(result.current.state.status).toBe("ready");
    expect(result.current.state.entries).toEqual([]);
  });

  it("shows the error of the list when the device cannot read its catalog", async () => {
    readLocalCatalog.mockRejectedValue(new Error("banco local fechado"));

    const { result } = renderHook(() => useStockList("org", local));

    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(result.current.state.entries).toEqual([]);
    expect(result.current.state.error).not.toBeNull();
  });

  it("drops the answer of the device for an older filter that arrives last", async () => {
    const older = deferred<unknown>();
    readLocalCatalog.mockReturnValueOnce(older.promise);
    const { result } = renderHook(() => useStockList("org", local));
    await waitFor(() => expect(readLocalCatalog).toHaveBeenCalledTimes(1));
    localStockEntries.mockReturnValue(DEVICE);

    act(() => {
      result.current.setFilters({ includeArchived: true });
    });
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toContain("Boné antigo")
    );
    localStockEntries.mockReturnValue([entry("Resposta antiga")]);
    await act(async () => {
      older.resolve({ rows: "antigas" });
      await older.promise;
    });

    expect(namesOf(result.current.state.entries)).toEqual([
      "Camiseta",
      "Calça",
      "Boné antigo",
    ]);
  });

  it("says nothing of an older read that fails after a newer one answered", async () => {
    const older = deferred<unknown>();
    readLocalCatalog.mockReturnValueOnce(older.promise);
    const { result } = renderHook(() => useStockList("org", local));
    await waitFor(() => expect(readLocalCatalog).toHaveBeenCalledTimes(1));

    act(() => {
      result.current.setFilters({ includeArchived: true });
    });
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toContain("Boné antigo")
    );
    await act(async () => {
      older.reject(new Error("banco local fechado"));
      await older.promise.catch(() => undefined);
    });

    expect(result.current.state.status).toBe("ready");
    expect(result.current.state.error).toBeNull();
  });
});

describe("useStockList: Carregar mais que falha", () => {
  const page = (nextCursor: string | null, ...names: string[]): StockPage => ({
    entries: names.map((name) => entry(name)),
    nextCursor,
  });

  it("says nothing of a page that fails after the filter changed", async () => {
    listBalances.mockReset();
    const moreFails = deferred<StockPage>();
    listBalances
      .mockResolvedValueOnce(page("cursor-1", "Camiseta"))
      .mockReturnValueOnce(moreFails.promise)
      .mockResolvedValue(page(null, "Calça"));
    const { result } = renderHook(() => useStockList("org"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    act(() => {
      result.current.loadMore();
    });
    await waitFor(() => expect(result.current.state.loadingMore).toBe(true));

    act(() => {
      result.current.setFilters({ stock: "without_stock" });
    });
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual(["Calça"])
    );
    await act(async () => {
      moreFails.reject(new Error("falha de teste"));
      await moreFails.promise.catch(() => undefined);
    });

    expect(result.current.state.moreError).toBeNull();
    expect(namesOf(result.current.state.entries)).toEqual(["Calça"]);
  });

  it("keeps the rows and says it could not load more when the page fails and nothing changed", async () => {
    listBalances.mockReset();
    listBalances
      .mockResolvedValueOnce(page("cursor-1", "Camiseta"))
      .mockRejectedValueOnce(new Error("falha de teste"));
    const { result } = renderHook(() => useStockList("org"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    act(() => {
      result.current.loadMore();
    });

    await waitFor(() => expect(result.current.state.moreError).not.toBeNull());
    expect(result.current.state.loadingMore).toBe(false);
    expect(namesOf(result.current.state.entries)).toEqual(["Camiseta"]);
  });
});
