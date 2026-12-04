// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { useStockEntryLink } from "./use-stock-entry-link";

interface Deferred<T> {
  promise: Promise<T>;
  reject: (reason: unknown) => void;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: Deferred<T>["resolve"] = () => undefined;
  let reject: Deferred<T>["reject"] = () => undefined;
  const promise = new Promise<T>((done, failed) => {
    resolve = done;
    reject = failed;
  });
  return { promise, reject, resolve };
}

interface ServerPage {
  entries: InventoryBalanceEntryReadModel[];
  nextCursor: null;
}

interface LocalFilterResult {
  entries: InventoryBalanceEntryReadModel[];
  more: boolean;
}

const mocks = vi.hoisted(() => ({
  filterLocalStockEntries: vi.fn(),
  listBalances: vi.fn(),
  localStockEntries: vi.fn(),
  readLocalCatalog: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown) => mocks.listBalances(input),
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

vi.mock("../offline/local-stock-entries", () => ({
  filterLocalStockEntries: (...args: unknown[]) =>
    mocks.filterLocalStockEntries(...args),
  localStockEntries: (...args: unknown[]) => mocks.localStockEntries(...args),
  readLocalCatalog: (...args: unknown[]) => mocks.readLocalCatalog(...args),
}));

const ORGANIZATION_ID = "org-1";
const VARIANT_ID = "3f2c9a64-7b1e-4d58-9c0a-1e2f3a4b5c6d";
const WRITER = { name: "writer" };
const OUTBOX = { name: "outbox" };
const ROWS = { rows: "local" };
const ENTRIES = [{ variantId: VARIANT_ID }];

function localWorkspace(
  writer: object = WRITER,
  outbox: object = OUTBOX
): LocalWorkspace {
  return { stores: { outbox, writer } } as unknown as LocalWorkspace;
}

function entry(quantity = 0): InventoryBalanceEntryReadModel {
  return {
    productName: "Camiseta",
    quantity,
    variantId: VARIANT_ID,
  } as unknown as InventoryBalanceEntryReadModel;
}

function page(...entries: InventoryBalanceEntryReadModel[]): ServerPage {
  return { entries, nextCursor: null };
}

interface HookProps {
  local: LocalWorkspace | null;
  organizationId: string;
}

function mount(search: string, local: LocalWorkspace | null = null) {
  window.history.replaceState(null, "", `/inventory${search}`);
  return renderHook(
    ({ local: workspace, organizationId }: HookProps) =>
      useStockEntryLink(organizationId, workspace),
    { initialProps: { local, organizationId: ORGANIZATION_ID } }
  );
}

const linkSearch = (extra = "") => `?entrada=${VARIANT_ID}&de=venda${extra}`;

// the hook chains a handful of promises between a read and its state update; far more rounds than that
const MICROTASK_ROUNDS = 20;

async function flushMicrotasks() {
  await act(async () => {
    let chain = Promise.resolve();
    for (let round = 0; round < MICROTASK_ROUNDS; round += 1) {
      chain = chain.then(() => undefined);
    }
    await chain;
  });
}

async function settle<T>(read: Deferred<T>, value: T) {
  read.resolve(value);
  await flushMicrotasks();
}

async function rejectRead<T>(read: Deferred<T>) {
  read.reject(new Error("read_failed"));
  await flushMicrotasks();
}

let serverReads: Deferred<ServerPage>[] = [];
let localReads: Deferred<typeof ROWS>[] = [];
let addressEvents = 0;
const countAddressEvent = () => {
  addressEvents += 1;
};

beforeEach(() => {
  serverReads = [];
  localReads = [];
  currentChecks.length = 0;
  addressEvents = 0;
  mocks.listBalances.mockReset();
  mocks.readLocalCatalog.mockReset();
  mocks.localStockEntries.mockReset();
  mocks.filterLocalStockEntries.mockReset();
  mocks.listBalances.mockImplementation(() => {
    const next = deferred<ServerPage>();
    serverReads.push(next);
    return next.promise;
  });
  mocks.readLocalCatalog.mockImplementation(() => {
    const next = deferred<typeof ROWS>();
    localReads.push(next);
    return next.promise;
  });
  mocks.localStockEntries.mockReturnValue(ENTRIES);
  mocks.filterLocalStockEntries.mockReturnValue({
    entries: [entry(4)],
    more: false,
  } satisfies LocalFilterResult);
  window.addEventListener("polaris:address", countAddressEvent);
});

afterEach(() => {
  cleanup();
  window.removeEventListener("polaris:address", countAddressEvent);
  window.history.replaceState(null, "", "/");
});

describe("useStockEntryLink", () => {
  describe("sem pedido de entrada ou com id que não é de variante", () => {
    it("sem entrada no endereço não lê nada e deixa o endereço como está", () => {
      const { result } = mount("?q=abc");

      expect(result.current).toEqual({ status: "none" });
      expect(mocks.listBalances).not.toHaveBeenCalled();
      expect(mocks.readLocalCatalog).not.toHaveBeenCalled();
      expect(window.location.search).toBe("?q=abc");
      expect(addressEvents).toBe(0);
    });

    it("id que não é UUID vira missing na primeira renderização, sem leitura", () => {
      const { result } = mount("?entrada=../../x&de=venda");

      expect(result.current).toEqual({ status: "missing" });
      expect(mocks.listBalances).not.toHaveBeenCalled();
      expect(mocks.readLocalCatalog).not.toHaveBeenCalled();
    });
  });

  describe("limpeza do endereço", () => {
    it("tira só os parâmetros do pedido e guarda os outros e o hash", () => {
      mount(`${linkSearch("&q=abc&quantidade=3")}#topo`);

      expect(window.location.pathname).toBe("/inventory");
      expect(window.location.search).toBe("?q=abc");
      expect(window.location.hash).toBe("#topo");
      expect(addressEvents).toBe(1);
    });

    it("sem outro parâmetro e sem hash o endereço fica só na rota", () => {
      mount(linkSearch());

      expect(window.location.pathname).toBe("/inventory");
      expect(window.location.search).toBe("");
      expect(window.location.hash).toBe("");
      expect(addressEvents).toBe(1);
    });
  });

  describe("leitura da variante", () => {
    it("com o aparelho lê pelo catálogo local e filtra pela variante", async () => {
      const { result } = mount(linkSearch("&quantidade=3"), localWorkspace());

      expect(result.current).toEqual({ status: "loading" });
      expect(mocks.listBalances).not.toHaveBeenCalled();
      expect(mocks.readLocalCatalog).toHaveBeenCalledTimes(1);
      expect(mocks.readLocalCatalog).toHaveBeenCalledWith(WRITER, OUTBOX);

      await settle(localReads[0] as Deferred<typeof ROWS>, ROWS);

      expect(mocks.localStockEntries).toHaveBeenCalledWith(ROWS);
      expect(mocks.filterLocalStockEntries).toHaveBeenCalledWith(ENTRIES, {
        productStatus: "all",
        variantIds: [VARIANT_ID],
      });
      expect(result.current).toEqual({
        entry: entry(4),
        quantity: 3,
        status: "found",
      });
    });

    it("com o aparelho, filtro sem entrada vira missing", async () => {
      mocks.filterLocalStockEntries.mockReturnValue({
        entries: [],
        more: false,
      });
      const { result } = mount(linkSearch(), localWorkspace());

      await settle(localReads[0] as Deferred<typeof ROWS>, ROWS);

      expect(result.current).toEqual({ status: "missing" });
    });

    it.each([
      ["só com o catálogo", { outbox: undefined, writer: WRITER }],
      ["só com a fila", { outbox: OUTBOX, writer: undefined }],
    ])("%s do aparelho não conta como aparelho", (_name, stores) => {
      mount(linkSearch(), { stores } as unknown as LocalWorkspace);

      expect(mocks.readLocalCatalog).not.toHaveBeenCalled();
      expect(mocks.listBalances).toHaveBeenCalledTimes(1);
    });

    it("sem o aparelho lê pelo servidor com o pedido exato da variante", async () => {
      const { result } = mount(linkSearch("&quantidade=2"));

      expect(result.current).toEqual({ status: "loading" });
      expect(mocks.readLocalCatalog).not.toHaveBeenCalled();
      expect(mocks.listBalances).toHaveBeenCalledTimes(1);
      expect(mocks.listBalances).toHaveBeenCalledWith({
        limit: 1,
        organizationId: ORGANIZATION_ID,
        productStatus: "all",
        stock: "all",
        variantIds: [VARIANT_ID],
      });

      await settle(serverReads[0] as Deferred<ServerPage>, page(entry(9)));

      expect(result.current).toEqual({
        entry: entry(9),
        quantity: 2,
        status: "found",
      });
    });

    it("sem o aparelho, página vazia vira missing", async () => {
      const { result } = mount(linkSearch());

      await settle(serverReads[0] as Deferred<ServerPage>, page());

      expect(result.current).toEqual({ status: "missing" });
    });
  });

  describe("falha não é final", () => {
    it("leitura do servidor que falha é unavailable, nunca missing", async () => {
      const { result } = mount(linkSearch());

      await rejectRead(serverReads[0] as Deferred<ServerPage>);

      expect(result.current).toEqual({ status: "unavailable" });
    });

    it("quando a cópia do aparelho abre depois da falha, a leitura é refeita por ela", async () => {
      const { result, rerender } = mount(linkSearch(), null);
      await rejectRead(serverReads[0] as Deferred<ServerPage>);
      expect(result.current).toEqual({ status: "unavailable" });

      rerender({ local: localWorkspace(), organizationId: ORGANIZATION_ID });
      expect(mocks.readLocalCatalog).toHaveBeenCalledTimes(1);
      expect(mocks.readLocalCatalog).toHaveBeenCalledWith(WRITER, OUTBOX);
      await settle(localReads[0] as Deferred<typeof ROWS>, ROWS);

      expect(mocks.listBalances).toHaveBeenCalledTimes(1);
      expect(result.current).toEqual({
        entry: entry(4),
        quantity: 1,
        status: "found",
      });
    });

    it("leitura do aparelho que falha também é unavailable, nunca missing", async () => {
      const { result } = mount(linkSearch(), localWorkspace());

      await rejectRead(localReads[0] as Deferred<typeof ROWS>);

      expect(result.current).toEqual({ status: "unavailable" });
    });
  });

  describe("depois de resolvido não lê de novo", () => {
    it("depois de found, trocar de loja ou de aparelho não refaz a leitura", async () => {
      const { result, rerender } = mount(linkSearch());
      await settle(serverReads[0] as Deferred<ServerPage>, page(entry(9)));
      const found = result.current;
      expect(found.status).toBe("found");

      rerender({ local: null, organizationId: "org-2" });
      rerender({ local: localWorkspace(), organizationId: "org-2" });
      rerender({
        local: localWorkspace({ name: "writer-2" }, { name: "outbox-2" }),
        organizationId: "org-3",
      });
      await flushMicrotasks();

      expect(mocks.listBalances).toHaveBeenCalledTimes(1);
      expect(mocks.readLocalCatalog).not.toHaveBeenCalled();
      expect(result.current).toBe(found);
    });

    it("depois de missing, trocar de loja ou de aparelho não refaz a leitura", async () => {
      const { result, rerender } = mount(linkSearch());
      await settle(serverReads[0] as Deferred<ServerPage>, page());
      expect(result.current).toEqual({ status: "missing" });

      rerender({ local: null, organizationId: "org-2" });
      rerender({ local: localWorkspace(), organizationId: "org-2" });
      await flushMicrotasks();

      expect(mocks.listBalances).toHaveBeenCalledTimes(1);
      expect(mocks.readLocalCatalog).not.toHaveBeenCalled();
      expect(result.current).toEqual({ status: "missing" });
    });
  });

  describe("quantidade do pedido", () => {
    it("quantidade inteira chega ao found", async () => {
      const { result } = mount(linkSearch("&quantidade=7"));

      await settle(serverReads[0] as Deferred<ServerPage>, page(entry()));

      expect(result.current).toMatchObject({ quantity: 7, status: "found" });
    });

    it.each([
      ["ausente", ""],
      ["zero", "&quantidade=0"],
      ["decimal", "&quantidade=1.5"],
      ["texto", "&quantidade=abc"],
    ])("quantidade %s chega como 1", async (_name, extra) => {
      const { result } = mount(linkSearch(extra));

      await settle(serverReads[0] as Deferred<ServerPage>, page(entry()));

      expect(result.current).toMatchObject({ quantity: 1, status: "found" });
    });

    it("pelo aparelho a quantidade também chega ao found", async () => {
      const { result } = mount(linkSearch("&quantidade=7"), localWorkspace());

      await settle(localReads[0] as Deferred<typeof ROWS>, ROWS);

      expect(result.current).toMatchObject({ quantity: 7, status: "found" });
    });
  });

  describe("resposta atrasada", () => {
    it("depois de desmontar a leitura deixa de ser a atual", async () => {
      const { unmount } = mount(linkSearch());
      expect(currentChecks).toHaveLength(1);
      const isCurrent = currentChecks[0] as () => boolean;
      expect(isCurrent()).toBe(true);

      unmount();
      await settle(serverReads[0] as Deferred<ServerPage>, page(entry(9)));

      expect(isCurrent()).toBe(false);
    });

    it("a resposta velha do servidor, resolvida depois da cópia do aparelho, não sobrescreve a nova", async () => {
      const { result, rerender } = mount(linkSearch(), null);
      const stale = serverReads[0] as Deferred<ServerPage>;
      const staleIsCurrent = currentChecks[0] as () => boolean;
      expect(staleIsCurrent()).toBe(true);

      rerender({ local: localWorkspace(), organizationId: ORGANIZATION_ID });
      expect(staleIsCurrent()).toBe(false);
      await settle(localReads[0] as Deferred<typeof ROWS>, ROWS);
      expect(result.current).toMatchObject({ status: "found" });

      await settle(stale, page());

      expect(result.current).toEqual({
        entry: entry(4),
        quantity: 1,
        status: "found",
      });
    });

    it("a falha velha do servidor, chegando depois da cópia do aparelho, não vira unavailable", async () => {
      const { result, rerender } = mount(linkSearch(), null);
      const stale = serverReads[0] as Deferred<ServerPage>;

      rerender({ local: localWorkspace(), organizationId: ORGANIZATION_ID });
      await settle(localReads[0] as Deferred<typeof ROWS>, ROWS);
      await rejectRead(stale);

      expect(result.current).toMatchObject({ status: "found" });
    });
  });
});
