// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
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

const localStockEntries = vi.fn();
vi.mock("../offline/local-stock-entries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../offline/local-stock-entries")>()),
  localStockEntries: (rows: unknown) => localStockEntries(rows),
  readLocalCatalog: () => Promise.resolve({ rows: "do aparelho" }),
}));

const local = {
  dataVersion: 0,
  online: false,
  runtime: {},
  stores: { outbox: {}, writer: {} },
} as unknown as LocalWorkspace;

const entry = (name: string, quantity: number) =>
  ({
    productName: name,
    productStatus: "active",
    quantity,
    values: [],
    variantId: `variante-${name}`,
  }) as unknown as InventoryBalanceEntryReadModel;

const DEVICE = [
  entry("Zerada", 0),
  entry("Um", 1),
  entry("Tres", 3),
  entry("Quatro", 4),
];

const LOW_FILTER = { stock: "low" } as const;

const namesOf = (rows: readonly InventoryBalanceEntryReadModel[]) =>
  rows.map(({ productName }) => productName);

afterEach(cleanup);

beforeEach(() => {
  listBalances.mockReset();
  listBalances.mockRejectedValue(new Error("sem conexão"));
  localStockEntries.mockReset();
  localStockEntries.mockReturnValue(DEVICE);
});

describe("useStockList sem conexão com o filtro Baixo", () => {
  it("lists only the balances above zero and up to the limit read on the device", async () => {
    const { result } = renderHook(() =>
      useStockList("org", local, LOW_FILTER, 3)
    );

    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    expect(namesOf(result.current.state.entries)).toEqual(["Um", "Tres"]);
    expect(listBalances).not.toHaveBeenCalled();
  });

  it("lists nothing while the device holds no limit", async () => {
    const { result } = renderHook(() =>
      useStockList("org", local, LOW_FILTER, null)
    );

    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    expect(result.current.state.entries).toEqual([]);
  });

  it("reads the list again with the new limit when it changes", async () => {
    const { rerender, result } = renderHook(
      ({ limit }: { limit: number | null }) =>
        useStockList("org", local, LOW_FILTER, limit),
      { initialProps: { limit: 1 as number | null } }
    );
    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual(["Um"])
    );

    act(() => {
      rerender({ limit: 4 });
    });

    await waitFor(() =>
      expect(namesOf(result.current.state.entries)).toEqual([
        "Um",
        "Tres",
        "Quatro",
      ])
    );
  });
});
