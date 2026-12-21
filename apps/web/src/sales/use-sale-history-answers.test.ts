// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import {
  canLoadMore,
  emptyHistoryFilters,
  SALES_PAGE_SIZE,
  type SalePage,
} from "./sale-history-model";
import { useSaleHistory } from "./use-sale-history";

const saleList = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { list: (input: unknown) => saleList(input) } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: () => Promise<T>) => read(),
}));

const recentSalesRows = vi.fn();
const writer = { recentSalesRows };

function workspace(dataVersion: number): LocalWorkspace {
  return {
    dataVersion,
    online: false,
    runtime: {},
    stores: { writer },
  } as unknown as LocalWorkspace;
}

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

const page = (hasMore: boolean, ...ids: string[]): SalePage => ({
  hasMore,
  sales: ids.map(sale),
});

const idsOf = (rows: readonly SaleListEntryReadModel[]) =>
  rows.map(({ id }) => id);

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const fullPageIds = Array.from({ length: SALES_PAGE_SIZE }, (_, index) =>
  String(index)
);

afterEach(cleanup);

beforeEach(() => {
  saleList.mockReset();
  recentSalesRows.mockReset();
  recentSalesRows.mockResolvedValue([]);
});

describe("useSaleHistory: o filtro com que a tela abre", () => {
  it("lê a primeira página já com o filtro recebido e o devolve em filters", async () => {
    saleList.mockResolvedValue(page(false, "a"));
    const opening = { ...emptyHistoryFilters, status: "cancelled" as const };

    const { result } = renderHook(() => useSaleHistory("org", null, opening));
    await waitFor(() => expect(result.current.state.list).toBe("ready"));

    expect(result.current.filters).toEqual(opening);
    expect(saleList).toHaveBeenCalledTimes(1);
    expect(saleList.mock.calls[0]?.[0]).toMatchObject({ status: "cancelled" });
  });
});

describe("useSaleHistory: resposta que chega depois de a tela pedir outra coisa", () => {
  it("ignora a página do filtro antigo que chega depois da página do novo", async () => {
    const first = deferred<SalePage>();
    saleList.mockReturnValueOnce(first.promise);
    saleList.mockResolvedValueOnce(page(false, "nova"));
    const { result } = renderHook(() => useSaleHistory("org"));

    act(() => result.current.setFilters({ status: "cancelled" }));
    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["nova"])
    );
    await act(async () => {
      first.resolve(page(false, "antiga"));
      await first.promise;
    });

    expect(idsOf(result.current.state.sales)).toEqual(["nova"]);
  });
});

describe("useSaleHistory: a cópia do aparelho muda de versão", () => {
  it("lê as vendas do aparelho de novo quando só a versão dos dados mudou", async () => {
    recentSalesRows.mockResolvedValueOnce([sale("v1")]);
    const { rerender, result } = renderHook(
      ({ version }) => useSaleHistory("org", workspace(version)),
      { initialProps: { version: 1 } }
    );
    await waitFor(() =>
      expect(idsOf(result.current.state.sales)).toEqual(["v1"])
    );

    recentSalesRows.mockResolvedValueOnce([sale("v1"), sale("v2")]);
    rerender({ version: 2 });

    await waitFor(() =>
      expect(idsOf(result.current.state.sales).sort()).toEqual(["v1", "v2"])
    );
    expect(recentSalesRows).toHaveBeenCalledTimes(2);
  });
});

describe("useSaleHistory: as linhas só carregam mais para a lista em que foram lidas", () => {
  function watchLoadMore(props: {
    local: LocalWorkspace | null;
    organizationId: string;
  }) {
    const seen: boolean[] = [];
    const view = renderHook(
      (current: typeof props) => {
        const history = useSaleHistory(current.organizationId, current.local);
        seen.push(canLoadMore(history.state, history.listKey));
        return history;
      },
      { initialProps: props }
    );
    return { seen, view };
  }

  it("não oferece carregar mais, nem por um quadro, quando a loja muda", async () => {
    saleList.mockResolvedValueOnce(page(true, ...fullPageIds));
    saleList.mockReturnValue(deferred<SalePage>().promise);
    const { seen, view } = watchLoadMore({ local: null, organizationId: "a" });
    await waitFor(() => expect(seen.at(-1)).toBe(true));

    seen.length = 0;
    view.rerender({ local: null, organizationId: "b" });
    await waitFor(() => expect(saleList).toHaveBeenCalledTimes(2));

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((offered) => !offered)).toBe(true);
  });

  it("não oferece carregar mais, nem por um quadro, quando a lista passa a vir do aparelho", async () => {
    saleList.mockResolvedValueOnce(page(true, ...fullPageIds));
    const { seen, view } = watchLoadMore({ local: null, organizationId: "a" });
    await waitFor(() => expect(seen.at(-1)).toBe(true));

    seen.length = 0;
    recentSalesRows.mockResolvedValue([sale("v1")]);
    view.rerender({ local: workspace(0), organizationId: "a" });
    await waitFor(() =>
      expect(idsOf(view.result.current.state.sales)).toEqual(["v1"])
    );

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((offered) => !offered)).toBe(true);
  });
});
