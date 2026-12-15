// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import type { StockPage } from "./stock-list-model";
import { useStockList } from "./use-stock-list";

const listBalances = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown, options?: unknown) =>
        listBalances(input, options),
    },
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => false,
}));
vi.mock("../lib/use-debounced-value", () => ({
  useDebouncedValue: <T>(value: T) => value,
}));

const readLocalCatalog = vi.fn();
vi.mock("../offline/local-stock-entries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../offline/local-stock-entries")>()),
  localStockEntries: () => [],
  readLocalCatalog: (...args: unknown[]) => readLocalCatalog(...args),
}));

const NOW = new Date("2026-12-15T12:00:00.000Z");
const CHECK_PASSES_MS = 500;

/** One object for every render: the hook reads again whenever its writer or outbox changes. */
const local = {
  dataVersion: 0,
  online: false,
  runtime: {},
  stores: { outbox: {}, writer: {} },
} as unknown as LocalWorkspace;

function entry(n: number): InventoryBalanceEntryReadModel {
  return {
    variantId: `variante-${n}`,
  } as unknown as InventoryBalanceEntryReadModel;
}

function page(nextCursor: string | null, ...ns: number[]): StockPage {
  return { entries: ns.map(entry), nextCursor };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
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
  const options = listBalances.mock.calls[call]?.[1] as
    | { signal?: AbortSignal }
    | undefined;
  return options?.signal;
}

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  listBalances.mockReset();
  readLocalCatalog.mockReset();
  vi.useFakeTimers({
    now: NOW,
    toFake: ["Date", "setInterval", "setTimeout"],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Estoque, a leitura da lista que a tela já não quer", () => {
  it("mudar o filtro com a leitura em curso cancela o sinal dela, sem erro na lista", async () => {
    listBalances.mockImplementationOnce(hangsUntilAborted);
    listBalances.mockResolvedValue(page(null, 2));
    const { result } = renderHook(() => useStockList("org"));
    await settle();
    const stale = signalOf(0);
    expect(stale?.aborted).toBe(false);

    act(() => result.current.setFilters({ includeArchived: true }));
    await settle(CHECK_PASSES_MS);

    expect(stale?.aborted).toBe(true);
    expect(signalOf(1)?.aborted).toBe(false);
    expect(result.current.state.status).toBe("ready");
  });

  it("sair com a leitura em curso cancela o sinal dela", async () => {
    listBalances.mockImplementationOnce(hangsUntilAborted);
    const { unmount } = renderHook(() => useStockList("org"));
    await settle();
    const stale = signalOf(0);
    expect(stale?.aborted).toBe(false);

    unmount();
    await settle(CHECK_PASSES_MS);

    expect(stale?.aborted).toBe(true);
  });

  it("'Carregar mais' deixado para trás cancela o sinal dele, sem erro", async () => {
    listBalances.mockResolvedValueOnce(page("cursor-1", 1));
    const { result } = renderHook(() => useStockList("org"));
    await settle();
    listBalances.mockImplementationOnce(hangsUntilAborted);
    act(() => result.current.loadMore());
    await settle();
    const more = signalOf(1);
    expect(more?.aborted).toBe(false);

    listBalances.mockResolvedValue(page(null, 2));
    act(() => result.current.setFilters({ includeArchived: true }));
    await settle(CHECK_PASSES_MS);

    expect(more?.aborted).toBe(true);
    expect(result.current.state.status).toBe("ready");
  });

  it("'Carregar mais' deixado para trás pela saída cancela o sinal dele", async () => {
    listBalances.mockResolvedValueOnce(page("cursor-1", 1));
    const { result, unmount } = renderHook(() => useStockList("org"));
    await settle();
    listBalances.mockImplementationOnce(hangsUntilAborted);
    act(() => result.current.loadMore());
    await settle();
    const more = signalOf(1);

    unmount();
    await settle(CHECK_PASSES_MS);

    expect(more?.aborted).toBe(true);
  });

  it("troca de organização com uma releitura pendente: a espera da loja anterior não recebe a resposta da outra", async () => {
    listBalances.mockResolvedValue(page(null, 1));
    const view = renderHook(({ id }) => useStockList(id), {
      initialProps: { id: "org-a" },
    });
    await settle();
    const otherOrganization = deferred<StockPage>();
    listBalances.mockImplementationOnce(hangsUntilAborted);

    let answer: boolean | undefined;
    act(() => {
      view.result.current.reload().then((read) => {
        answer = read;
      });
    });
    await settle();
    expect(listBalances).toHaveBeenCalledTimes(2);

    listBalances.mockReturnValueOnce(otherOrganization.promise);
    view.rerender({ id: "org-b" });
    await settle();
    expect(listBalances).toHaveBeenCalledTimes(3);
    expect(listBalances.mock.calls[2]?.[0]).toMatchObject({
      organizationId: "org-b",
    });

    otherOrganization.resolve(page(null, 9));
    await settle(CHECK_PASSES_MS);

    expect(view.result.current.state.status).toBe("ready");
    expect(view.result.current.state.entries.map((e) => e.variantId)).toEqual([
      "variante-9",
    ]);
    expect(answer).toBeUndefined();
  });
});

describe("Estoque, reload() sobre a cópia do aparelho", () => {
  it("responde true quando a leitura da cópia dá certo", async () => {
    readLocalCatalog.mockResolvedValue({ rows: "do aparelho" });
    const { result } = renderHook(() => useStockList("org", local));
    await settle();
    expect(result.current.state.status).toBe("ready");

    let read: Promise<boolean> = Promise.resolve(false);
    act(() => {
      read = result.current.reload();
    });
    await settle();

    expect(await read).toBe(true);
    expect(readLocalCatalog).toHaveBeenCalledTimes(2);
    expect(listBalances).not.toHaveBeenCalled();
  });

  it("responde false quando a leitura da cópia falha", async () => {
    readLocalCatalog.mockResolvedValueOnce({ rows: "do aparelho" });
    const { result } = renderHook(() => useStockList("org", local));
    await settle();
    expect(result.current.state.status).toBe("ready");

    readLocalCatalog.mockRejectedValueOnce(new Error("cópia ilegível"));
    let read: Promise<boolean> = Promise.resolve(true);
    act(() => {
      read = result.current.reload();
    });
    await settle();

    expect(await read).toBe(false);
    expect(result.current.state.refresh).toBe("failed");
  });
});
