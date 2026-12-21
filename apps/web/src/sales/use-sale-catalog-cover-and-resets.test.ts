// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { useSaleCatalog } from "./use-sale-catalog";

const shared = vi.hoisted(() => ({ thumbs: false }));

const listBalances = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: (input: unknown) => listBalances(input) },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: () => Promise<T>) => read(),
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => shared.thumbs,
}));
vi.mock("../lib/current-organization-model", () => ({
  browserStorage: () => null,
}));
vi.mock("../lib/payment-profile-cache", () => ({
  readPaymentProfileCache: () => [],
  writePaymentProfileCache: () => undefined,
}));
vi.mock("../lib/sign-out", () => ({ isSigningOut: () => false }));
vi.mock("../offline/runtime/enabled", () => ({
  OFFLINE_RUNTIME_ENABLED: false,
}));

const readRows = vi.fn();
vi.mock("../offline/local-stock-entries", () => ({
  filterLocalStockEntries: (
    entries: readonly InventoryBalanceEntryReadModel[],
    filter: { variantIds: readonly string[] }
  ) => ({
    entries: entries.filter(({ variantId }) =>
      filter.variantIds.includes(variantId)
    ),
    more: false,
  }),
  localStockEntries: (rows: unknown) => rows,
  readLocalCatalog: (writer: unknown, outbox: unknown) =>
    readRows(writer, outbox),
}));

const onProfilesLoaded = vi.fn();

const device = {
  stores: { outbox: { name: "outbox" }, writer: { name: "writer" } },
} as unknown as LocalWorkspace;

function entry(
  variantId: string,
  quantity: number,
  listPrice: string | null = null
): InventoryBalanceEntryReadModel {
  return {
    listPrice,
    movingAverageCost: null,
    quantity,
    variantId,
    version: 1,
  } as unknown as InventoryBalanceEntryReadModel;
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function renderCatalog(
  props: { local: LocalWorkspace | null } = { local: null },
  openVariantIds: () => readonly string[] = () => []
) {
  return renderHook(
    (current: { local: LocalWorkspace | null }) =>
      useSaleCatalog("org", onProfilesLoaded, current.local, openVariantIds),
    { initialProps: props }
  );
}

beforeEach(() => {
  shared.thumbs = false;
  listBalances.mockReset();
  readRows.mockReset();
  readRows.mockResolvedValue([]);
});

afterEach(cleanup);

describe("useSaleCatalog: a capa pedida acompanha a bandeira das miniaturas", () => {
  it("o refresh de uma venda com a bandeira ligada pede as capas", async () => {
    shared.thumbs = true;
    listBalances.mockResolvedValue({ entries: [entry("v1", 2)] });
    const { result } = renderCatalog();

    act(() => result.current.refresh(["v1"]));
    await waitFor(() => expect(result.current.stock.v1?.status).toBe("ready"));

    expect(listBalances).toHaveBeenCalledWith(
      expect.objectContaining({ variantIds: ["v1"], withCover: true })
    );
  });

  it("a leitura das linhas de um carrinho que voltou também pede as capas", async () => {
    shared.thumbs = true;
    listBalances.mockResolvedValue({ entries: [entry("v1", 2)] });
    const { result } = renderCatalog();

    await act(async () => {
      await result.current.readLines(["v1"]);
    });

    expect(listBalances).toHaveBeenCalledWith(
      expect.objectContaining({ variantIds: ["v1"], withCover: true })
    );
  });

  it("ligar a bandeira com a venda aberta lê as linhas de novo, com as capas", async () => {
    listBalances.mockResolvedValue({ entries: [entry("v1", 2)] });
    const { rerender } = renderCatalog({ local: null }, () => ["v1"]);
    expect(listBalances).not.toHaveBeenCalled();

    shared.thumbs = true;
    rerender({ local: null });

    await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(1));
    expect(listBalances).toHaveBeenCalledWith(
      expect.objectContaining({ variantIds: ["v1"], withCover: true })
    );
  });
});

describe("useSaleCatalog: leituras que perdem a vez", () => {
  it("esquecer o estoque faz uma leitura em curso não trazer o estoque velho de volta", async () => {
    const pending = deferred<{ entries: InventoryBalanceEntryReadModel[] }>();
    listBalances.mockReturnValue(pending.promise);
    const { result } = renderCatalog();

    act(() => result.current.refresh(["v1"]));
    expect(result.current.stock.v1).toEqual({ status: "loading" });

    act(() => result.current.resetStock());
    expect(result.current.stock).toEqual({});

    await act(async () => {
      pending.resolve({ entries: [entry("v1", 5)] });
      await pending.promise;
    });

    expect(result.current.stock).toEqual({});
  });

  it("a leitura do aparelho que falha depois de o app voltar à rede não derruba a leitura nova", async () => {
    const onDevice = deferred<unknown>();
    readRows.mockReturnValueOnce(onDevice.promise);
    const onServer = deferred<{ entries: InventoryBalanceEntryReadModel[] }>();
    listBalances.mockReturnValue(onServer.promise);
    const { rerender, result } = renderCatalog({ local: device });

    act(() => {
      result.current.readLines(["v1"]).catch(() => undefined);
    });
    rerender({ local: null });
    act(() => result.current.refresh(["v1"]));
    expect(result.current.stock.v1).toEqual({ status: "loading" });

    await act(async () => {
      onDevice.reject(new Error("aparelho"));
      await onDevice.promise.catch(() => undefined);
    });

    expect(result.current.stock.v1).toEqual({ status: "loading" });

    await act(async () => {
      onServer.resolve({ entries: [entry("v1", 4)] });
      await onServer.promise;
    });
    expect(result.current.stock.v1?.status).toBe("ready");
  });
});

describe("useSaleCatalog: preços de tabela da leitura do aparelho", () => {
  it("o refresh feito no aparelho lembra o preço de tabela de cada variante", async () => {
    readRows.mockResolvedValue([entry("v1", 3, "12.00")]);
    const { result } = renderCatalog({ local: device });

    act(() => result.current.refresh(["v1"]));
    await waitFor(() => expect(result.current.stock.v1?.status).toBe("ready"));

    expect(result.current.listPrices.current.get("v1")).toBe("12.00");
  });
});
