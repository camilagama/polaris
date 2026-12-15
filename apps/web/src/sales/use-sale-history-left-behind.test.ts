// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SALES_PAGE_SIZE, type SalePage } from "./sale-history-model";
import { useSaleHistory } from "./use-sale-history";

const saleList = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    sale: {
      list: (input: unknown, options?: unknown) => saleList(input, options),
    },
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));

const NOW = new Date("2026-12-15T12:00:00.000Z");
const TRANSIENT = { code: "SERVICE_UNAVAILABLE" };
const BEYOND_THE_FIRST_WAIT_MS = 2000;

function sale(id: string): SaleListEntryReadModel {
  return { id } as unknown as SaleListEntryReadModel;
}

function page(hasMore: boolean, ...ids: string[]): SalePage {
  return { hasMore, sales: ids.map(sale) };
}

/** A call that only ends when its signal aborts, as a real request does. */
function hangsUntilAborted(
  _input: unknown,
  options?: { signal?: AbortSignal }
) {
  return new Promise<never>((_resolve, reject) => {
    options?.signal?.addEventListener("abort", () =>
      reject(options.signal?.reason)
    );
  });
}

function signalOf(call: number): AbortSignal | undefined {
  const options = saleList.mock.calls[call]?.[1] as
    | { signal?: AbortSignal }
    | undefined;
  return options?.signal;
}

describe("Histórico de vendas, a leitura que a tela já não quer", () => {
  beforeEach(() => {
    saleList.mockReset();
    vi.useFakeTimers({
      now: NOW,
      toFake: ["Date", "setInterval", "setTimeout"],
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("mudar o filtro durante a espera da 2ª tentativa não lê de novo a lista antiga", async () => {
    saleList
      .mockRejectedValueOnce(TRANSIENT)
      .mockResolvedValue(page(false, "nova"));
    const { result } = renderHook(() => useSaleHistory("org-a"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(saleList).toHaveBeenCalledTimes(1);

    act(() => result.current.setFilters({ status: "cancelled" }));
    await act(() => vi.advanceTimersByTimeAsync(BEYOND_THE_FIRST_WAIT_MS));

    expect(saleList).toHaveBeenCalledTimes(2);
    expect(saleList.mock.calls[1]?.[0]).toMatchObject({ status: "cancelled" });
    expect(result.current.state.sales.map((entry) => entry.id)).toEqual([
      "nova",
    ]);
  });

  it("mudar o filtro com a leitura em curso cancela o sinal dela, sem erro na lista", async () => {
    saleList.mockImplementationOnce(hangsUntilAborted);
    saleList.mockResolvedValue(page(false, "nova"));
    const { result } = renderHook(() => useSaleHistory("org-a"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    const stale = signalOf(0);
    expect(stale?.aborted).toBe(false);

    act(() => result.current.setFilters({ status: "cancelled" }));
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(stale?.aborted).toBe(true);
    expect(signalOf(1)?.aborted).toBe(false);
    expect(result.current.state.list).toBe("ready");
  });

  it("'Carregar mais' deixado para trás cancela o sinal dele, sem erro", async () => {
    const full = Array.from({ length: SALES_PAGE_SIZE }, (_, index) =>
      String(index)
    );
    saleList.mockResolvedValueOnce(page(true, ...full));
    const { result } = renderHook(() => useSaleHistory("org-a"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    saleList.mockImplementationOnce(hangsUntilAborted);
    act(() => result.current.loadMore());
    await act(() => vi.advanceTimersByTimeAsync(0));
    const more = signalOf(1);
    expect(more?.aborted).toBe(false);

    saleList.mockResolvedValue(page(false, "nova"));
    act(() => result.current.setFilters({ status: "cancelled" }));
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(more?.aborted).toBe(true);
    expect(result.current.state.list).toBe("ready");
  });

  it("sem mudar o filtro, a 2ª tentativa responde e a lista mostra os dados", async () => {
    saleList
      .mockRejectedValueOnce(TRANSIENT)
      .mockResolvedValue(page(false, "a", "b"));
    const { result } = renderHook(() => useSaleHistory("org-a"));
    await act(() => vi.advanceTimersByTimeAsync(0));

    await act(() => vi.advanceTimersByTimeAsync(BEYOND_THE_FIRST_WAIT_MS));

    expect(saleList).toHaveBeenCalledTimes(2);
    expect(result.current.state.sales.map((entry) => entry.id)).toEqual([
      "a",
      "b",
    ]);
    expect(signalOf(0)).toBe(signalOf(1));
    expect(signalOf(0)?.aborted).toBe(false);
  });
});
