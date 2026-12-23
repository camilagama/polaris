// @vitest-environment happy-dom
import type {
  InventoryBalanceEntryReadModel,
  InventoryBalanceReadModel,
} from "@polaris/contracts";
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
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: { isOnline: () => true, mayRetryRead: () => false },
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => false,
}));

const entry = {
  movingAverageCost: null,
  quantity: 3,
  updatedAt: "2026-12-01T12:00:00.000Z",
  variantId: "variante-1",
  version: 4,
} as unknown as InventoryBalanceEntryReadModel;

vi.mock("../offline/local-stock-entries", () => ({
  filterLocalStockEntries: () => ({ entries: [entry], more: false }),
  localStockEntries: () => [],
  readLocalCatalog: () => Promise.resolve([]),
}));

/** One object for every render: the hook reads again whenever its writer or outbox changes. */
const offline = {
  dataVersion: 0,
  online: false,
  runtime: {},
  stores: { outbox: {}, writer: {} },
} as unknown as LocalWorkspace;

beforeEach(() => {
  listBalances.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("Estoque, as linhas da lista", () => {
  it("a conexão volta e a leitura do servidor falha: as linhas do aparelho, sem custo, não passam por linhas do servidor", async () => {
    listBalances.mockRejectedValue(new Error("falha de teste"));
    const { rerender, result } = renderHook(
      (props: { local: LocalWorkspace | null }) =>
        useStockList("org", props.local),
      { initialProps: { local: offline as LocalWorkspace | null } }
    );
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    expect(result.current.state.entries).toEqual([entry]);

    rerender({ local: null });

    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(result.current.state.entries).toEqual([]);
  });

  it("um movimento confirmado leva à linha o saldo e o instante dele", async () => {
    listBalances.mockResolvedValue({ entries: [entry], nextCursor: null });
    const { result } = renderHook(() => useStockList("org"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    act(() =>
      result.current.applyBalance(
        {
          movingAverageCost: "2.50",
          quantity: 9,
          variantId: "variante-1",
          version: 5,
        } as InventoryBalanceReadModel,
        "2026-12-15T12:00:00.000Z"
      )
    );

    expect(result.current.state.entries).toEqual([
      {
        ...entry,
        movingAverageCost: "2.50",
        quantity: 9,
        updatedAt: "2026-12-15T12:00:00.000Z",
        version: 5,
      },
    ]);
  });
});
