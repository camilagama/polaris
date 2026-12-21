// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import type { SalePage } from "./sale-history-model";
import { useSaleHistory } from "./use-sale-history";

const saleList = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { list: (input: unknown) => saleList(input) } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: () => Promise<T>) => read(),
}));

const recentSalesRows = vi.fn();

/** One object for every render: the hook reads again whenever its writer changes. */
const local = {
  dataVersion: 0,
  online: false,
  runtime: {},
  stores: { writer: { recentSalesRows } },
} as unknown as LocalWorkspace;

function sale(id: string): SaleListEntryReadModel {
  return {
    customerName: null,
    hasReturns: false,
    id,
    occurredAt: "2026-12-10T10:00:00.000Z",
    occurredOn: "2026-12-10",
    status: "confirmed",
  } as unknown as SaleListEntryReadModel;
}

const page = (...ids: string[]): SalePage => ({
  hasMore: false,
  sales: ids.map(sale),
});

const idsOf = (rows: readonly SaleListEntryReadModel[]) =>
  rows.map(({ id }) => id).sort();

afterEach(cleanup);

beforeEach(() => {
  saleList.mockReset();
  recentSalesRows.mockReset();
});

describe("useSaleHistory: reading the list again on purpose", () => {
  it("reads the first page again after it failed, so Tentar de novo brings the sales", async () => {
    saleList
      .mockRejectedValueOnce(new Error("sem rede"))
      .mockResolvedValueOnce(page("venda-1", "venda-2"));
    const { result } = renderHook(() => useSaleHistory("org"));
    await waitFor(() => expect(result.current.state.list).toBe("error"));
    expect(saleList).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.reload();
    });
    await waitFor(() => expect(result.current.state.list).toBe("ready"));

    expect(saleList).toHaveBeenCalledTimes(2);
    expect(saleList.mock.calls[1]?.[0]).toEqual(saleList.mock.calls[0]?.[0]);
    expect(idsOf(result.current.state.sales)).toEqual(["venda-1", "venda-2"]);
  });

  it("reads the first page again under a list that is showing, and shows what the server has now", async () => {
    saleList
      .mockResolvedValueOnce(page("venda-1"))
      .mockResolvedValueOnce(page("venda-1", "venda-2"));
    const { result } = renderHook(() => useSaleHistory("org"));
    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["venda-1"])
    );

    act(() => {
      result.current.reload();
    });
    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["venda-1", "venda-2"])
    );

    expect(saleList).toHaveBeenCalledTimes(2);
  });

  it("changes reloadVersion by one at each reload, so the total beside the list reads again too", async () => {
    saleList.mockResolvedValue(page("venda-1"));
    const { result } = renderHook(() => useSaleHistory("org"));
    await waitFor(() => expect(result.current.state.list).toBe("ready"));
    expect(result.current.reloadVersion).toBe(0);

    act(() => {
      result.current.reload();
    });
    await waitFor(() => expect(result.current.state.list).toBe("ready"));
    expect(saleList).toHaveBeenCalledTimes(2);
    expect(result.current.reloadVersion).toBe(1);

    act(() => {
      result.current.reload();
    });
    await waitFor(() => expect(result.current.state.list).toBe("ready"));
    expect(saleList).toHaveBeenCalledTimes(3);
    expect(result.current.reloadVersion).toBe(2);
  });

  it("reads the device's sales again without connection", async () => {
    recentSalesRows
      .mockResolvedValueOnce([sale("venda-1")])
      .mockResolvedValueOnce([sale("venda-1"), sale("venda-2")]);
    const { result } = renderHook(() => useSaleHistory("org", local));
    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["venda-1"])
    );

    act(() => {
      result.current.reload();
    });
    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["venda-1", "venda-2"])
    );

    expect(recentSalesRows).toHaveBeenCalledTimes(2);
    expect(saleList).not.toHaveBeenCalled();
  });
});
