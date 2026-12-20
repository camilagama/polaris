// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaThumbsFlagProvider } from "../lib/media-thumbs-flag";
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

const readLocalCatalog = vi.fn();
const localStockEntries = vi.fn();
vi.mock("../offline/local-stock-entries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../offline/local-stock-entries")>()),
  localStockEntries: (rows: unknown) => localStockEntries(rows),
  readLocalCatalog: (...args: unknown[]) => readLocalCatalog(...args),
}));

const local = {
  dataVersion: 0,
  online: false,
  runtime: {},
  stores: { outbox: {}, writer: {} },
} as unknown as LocalWorkspace;

function entry(name: string, quantity: number): InventoryBalanceEntryReadModel {
  return {
    productName: name,
    productStatus: "active",
    quantity,
    values: [],
    variantId: `variante-${name}`,
  } as unknown as InventoryBalanceEntryReadModel;
}

const page = (nextCursor: string | null, ...names: string[]): StockPage => ({
  entries: names.map((name) => entry(name, 3)),
  nextCursor,
});

const namesOf = (rows: readonly InventoryBalanceEntryReadModel[]) =>
  rows.map(({ productName }) => productName);

const withThumbnails =
  (enabled: boolean) =>
  ({ children }: { children: ReactNode }) =>
    createElement(MediaThumbsFlagProvider, { value: enabled }, children);

afterEach(cleanup);

beforeEach(() => {
  listBalances.mockReset();
  readLocalCatalog.mockReset();
  readLocalCatalog.mockResolvedValue({ rows: "do aparelho" });
  localStockEntries.mockReset();
  localStockEntries.mockReturnValue([entry("Camiseta", 3), entry("Calça", 0)]);
});

describe("useStockList: what the stock list asks the server", () => {
  it("asks for the covers on the first page and on Carregar mais when the store has thumbnails on", async () => {
    listBalances
      .mockResolvedValueOnce(page("cursor-1", "Camiseta"))
      .mockResolvedValueOnce(page(null, "Calça"));
    const { result } = renderHook(() => useStockList("org"), {
      wrapper: withThumbnails(true),
    });
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    act(() => {
      result.current.loadMore();
    });
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual([
        "Camiseta",
        "Calça",
      ])
    );

    expect(listBalances).toHaveBeenCalledTimes(2);
    expect(listBalances.mock.calls[0]?.[0]).toMatchObject({
      organizationId: "org",
      withCover: true,
    });
    expect(listBalances.mock.calls[1]?.[0]).toMatchObject({
      cursor: "cursor-1",
      withCover: true,
    });
  });

  it("asks for no covers on any page when the store has thumbnails off", async () => {
    listBalances
      .mockResolvedValueOnce(page("cursor-1", "Camiseta"))
      .mockResolvedValueOnce(page(null, "Calça"));
    const { result } = renderHook(() => useStockList("org"), {
      wrapper: withThumbnails(false),
    });
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    act(() => {
      result.current.loadMore();
    });
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual([
        "Camiseta",
        "Calça",
      ])
    );

    expect(listBalances).toHaveBeenCalledTimes(2);
    expect(listBalances.mock.calls[0]?.[0]).not.toHaveProperty("withCover");
    expect(listBalances.mock.calls[1]?.[0]).not.toHaveProperty("withCover");
  });

  it("reads the first page with the filters the screen was opened with", async () => {
    listBalances.mockResolvedValue(page(null, "Calça"));
    const { result } = renderHook(() =>
      useStockList("org", null, {
        includeArchived: true,
        stock: "without_stock",
      })
    );
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    expect(listBalances).toHaveBeenCalledTimes(1);
    expect(listBalances.mock.calls[0]?.[0]).toMatchObject({
      productStatus: "all",
      stock: "without_stock",
    });
    expect(result.current.filters).toMatchObject({
      includeArchived: true,
      stock: "without_stock",
    });
  });

  it("reads the list again with the filter the shopkeeper picked", async () => {
    listBalances.mockResolvedValue(page(null, "Camiseta"));
    const { result } = renderHook(() => useStockList("org"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    act(() => {
      result.current.setFilters({ stock: "with_stock" });
    });
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    expect(listBalances).toHaveBeenCalledTimes(2);
    expect(listBalances.mock.calls[1]?.[0]).toMatchObject({
      stock: "with_stock",
    });
  });
});

describe("useStockList: the search", () => {
  it("reads the list once, after the typing pauses, and not at every letter", async () => {
    listBalances.mockResolvedValue(page(null, "Camiseta"));
    const { result } = renderHook(() => useStockList("org"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    expect(listBalances).toHaveBeenCalledTimes(1);

    for (const typed of ["c", "ca", "cam"]) {
      act(() => {
        result.current.setFilters({ query: typed });
      });
    }
    await new Promise((later) => setTimeout(later, 100));

    expect(listBalances).toHaveBeenCalledTimes(1);
    expect(result.current.filters.query).toBe("cam");

    await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    expect(listBalances).toHaveBeenCalledTimes(2);
    expect(listBalances.mock.calls[1]?.[0]).toMatchObject({ query: "cam" });
  });
});

describe("useStockList: the device's list follows the stock filter", () => {
  it("shows only the variants with stock, then only the ones without", async () => {
    const { result } = renderHook(() => useStockList("org", local));
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual([
        "Camiseta",
        "Calça",
      ])
    );

    act(() => {
      result.current.setFilters({ stock: "with_stock" });
    });
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual(["Camiseta"])
    );

    act(() => {
      result.current.setFilters({ stock: "without_stock" });
    });
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual(["Calça"])
    );
    expect(listBalances).not.toHaveBeenCalled();
  });
});
