// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { useStockEntryLink } from "./use-stock-entry-link";

const mocks = vi.hoisted(() => ({
  filterLocalStockEntries: vi.fn(),
  listBalances: vi.fn(),
  localStockEntries: vi.fn(),
  readLocalCatalog: vi.fn(),
}));

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown, options: unknown) =>
        mocks.listBalances(input, options),
    },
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
const LOCAL = {
  stores: { outbox: { name: "outbox" }, writer: { name: "writer" } },
} as unknown as LocalWorkspace;
const DEVICE_ENTRY = {
  productName: "Camiseta do aparelho",
  quantity: 3,
  variantId: VARIANT_ID,
} as unknown as InventoryBalanceEntryReadModel;

const settle = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function readHangingUntilAborted() {
  mocks.listBalances.mockImplementation(
    (_input: unknown, options?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () =>
          reject(options.signal?.reason)
        );
      })
  );
}

function serverSignal(): AbortSignal | undefined {
  const options = mocks.listBalances.mock.calls[0]?.at(1) as
    | { signal?: AbortSignal }
    | undefined;
  return options?.signal;
}

function mount(local: LocalWorkspace | null) {
  window.history.replaceState(
    null,
    "",
    `/inventory?entrada=${VARIANT_ID}&de=venda`
  );
  return renderHook(
    (props: { local: LocalWorkspace | null }) =>
      useStockEntryLink(ORGANIZATION_ID, props.local),
    { initialProps: { local } }
  );
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  for (const mock of Object.values(mocks)) {
    mock.mockReset();
  }
  mocks.readLocalCatalog.mockResolvedValue({ rows: "local" });
  mocks.localStockEntries.mockReturnValue([DEVICE_ENTRY]);
  mocks.filterLocalStockEntries.mockReturnValue({
    entries: [DEVICE_ENTRY],
    more: false,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/inventory");
});

describe("useStockEntryLink: a leitura deixada para trás é cancelada", () => {
  it("desmontar a tela com a leitura no ar cancela o signal e não repete a chamada", async () => {
    readHangingUntilAborted();
    const { unmount } = mount(null);
    await settle(0);
    const signal = serverSignal();
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);

    unmount();
    await settle(10_000);

    expect(signal?.aborted).toBe(true);
    expect(mocks.listBalances).toHaveBeenCalledTimes(1);
  });

  it("a cópia do aparelho pronta com a leitura do servidor no ar cancela o signal e mostra a linha do aparelho", async () => {
    readHangingUntilAborted();
    const { rerender, result } = mount(null);
    await settle(0);
    const signal = serverSignal();
    expect(signal?.aborted).toBe(false);
    expect(result.current.status).toBe("loading");

    rerender({ local: LOCAL });
    await settle(10_000);

    expect(signal?.aborted).toBe(true);
    expect(mocks.listBalances).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({
      entry: DEVICE_ENTRY,
      quantity: 1,
      status: "found",
    });
  });
});
