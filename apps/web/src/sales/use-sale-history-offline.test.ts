// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { useSaleHistory } from "./use-sale-history";

const saleList = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { list: (input: unknown) => saleList(input) } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: () => Promise<T>) => read(),
}));

const recentSalesRows = vi.fn();

/** What the screen gets from `useLocalWorkspace` once the device holds a complete copy of the organization. */
function workspace(dataVersion: number): LocalWorkspace {
  return {
    dataVersion,
    online: false,
    runtime: {},
    stores: { writer: { recentSalesRows } },
  } as unknown as LocalWorkspace;
}

function sale(
  id: string,
  status: "cancelled" | "confirmed",
  occurredAt: string
): SaleListEntryReadModel {
  return {
    customerName: null,
    hasReturns: false,
    id,
    occurredAt,
    occurredOn: occurredAt.slice(0, 10),
    status,
  } as unknown as SaleListEntryReadModel;
}

/** One object for every render: the hook reads again whenever its writer changes. */
const local = workspace(0);

const ROWS = [
  sale("venda-1", "confirmed", "2026-12-08T10:00:00.000Z"),
  sale("venda-2", "cancelled", "2026-12-09T10:00:00.000Z"),
  sale("venda-3", "confirmed", "2026-12-10T10:00:00.000Z"),
];

const idsOf = (rows: readonly SaleListEntryReadModel[]) =>
  rows.map(({ id }) => id);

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
  saleList.mockReset();
  saleList.mockRejectedValue(new Error("sem conexão"));
  recentSalesRows.mockReset();
  recentSalesRows.mockResolvedValue(ROWS);
});

describe("useSaleHistory sem conexão (cópia do aparelho)", () => {
  it("reads the sales the device keeps, newest first, and never asks the server, even at data version 0", async () => {
    const { result } = renderHook(() => useSaleHistory("org", local));

    await waitFor(() => expect(result.current.state.list).toBe("ready"));

    expect(recentSalesRows).toHaveBeenCalledTimes(1);
    expect(saleList).not.toHaveBeenCalled();
    expect(idsOf(result.current.state.sales)).toEqual([
      "venda-3",
      "venda-2",
      "venda-1",
    ]);
    expect(result.current.state.hasMore).toBe(false);
  });

  it("filters the device's sales with the filter in force", async () => {
    const { result } = renderHook(() => useSaleHistory("org", local));
    await waitFor(() => expect(result.current.state.list).toBe("ready"));

    act(() => {
      result.current.setFilters({ status: "cancelled" });
    });

    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["venda-2"])
    );
    expect(saleList).not.toHaveBeenCalled();
  });

  it("shows the error of the list when the device cannot read its sales", async () => {
    recentSalesRows.mockRejectedValue(new Error("banco local fechado"));

    const { result } = renderHook(() => useSaleHistory("org", local));

    await waitFor(() => expect(result.current.state.list).toBe("error"));
    expect(result.current.state.sales).toEqual([]);
    expect(result.current.state.listError).not.toBeNull();
  });

  it("drops the answer of the device for an older filter that arrives last", async () => {
    const older = deferred<SaleListEntryReadModel[]>();
    recentSalesRows.mockReturnValueOnce(older.promise);
    const { result } = renderHook(() => useSaleHistory("org", local));
    await waitFor(() => expect(recentSalesRows).toHaveBeenCalledTimes(1));

    act(() => {
      result.current.setFilters({ status: "cancelled" });
    });
    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["venda-2"])
    );
    await act(async () => {
      older.resolve([
        sale("venda-antiga", "confirmed", "2026-12-01T10:00:00.000Z"),
      ]);
      await older.promise;
    });

    expect(idsOf(result.current.state.sales)).toEqual(["venda-2"]);
    expect(result.current.state.list).toBe("ready");
  });

  it("says nothing of an older read that fails after a newer one answered", async () => {
    const older = deferred<SaleListEntryReadModel[]>();
    recentSalesRows.mockReturnValueOnce(older.promise);
    const { result } = renderHook(() => useSaleHistory("org", local));
    await waitFor(() => expect(recentSalesRows).toHaveBeenCalledTimes(1));

    act(() => {
      result.current.setFilters({ status: "cancelled" });
    });
    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["venda-2"])
    );
    await act(async () => {
      older.reject(new Error("banco local fechado"));
      await older.promise.catch(() => undefined);
    });

    expect(result.current.state.list).toBe("ready");
    expect(idsOf(result.current.state.sales)).toEqual(["venda-2"]);
  });
});
