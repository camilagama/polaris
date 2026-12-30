// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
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
  readWithRetry: <T,>(read: () => Promise<T>) => read(),
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => false,
}));

const readLocalCatalog = vi.fn();
vi.mock("../offline/local-stock-entries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../offline/local-stock-entries")>()),
  readLocalCatalog: (...args: unknown[]) => readLocalCatalog(...args),
}));

/** One object for every render: the hook reads again whenever its writer or outbox changes. */
const local = {
  dataVersion: 0,
  online: false,
  runtime: {},
  stores: { outbox: {}, writer: {} },
} as unknown as LocalWorkspace;

afterEach(cleanup);

beforeEach(() => {
  listBalances.mockReset();
  readLocalCatalog.mockReset();
});

describe("useStockList: a leitura que falha diz de onde vinha", () => {
  it.each([
    ["TypeError", new TypeError("Failed to fetch")],
    ["erro comum", new Error("banco local fechado")],
  ])(
    "com %s na cópia do aparelho, não diz que a conexão falhou",
    async (_name, failure) => {
      readLocalCatalog.mockRejectedValue(failure);

      const { result } = renderHook(() => useStockList("org", local));

      await waitFor(() => expect(result.current.state.status).toBe("error"));
      expect(result.current.state.error).toBe(
        "Não foi possível carregar o estoque do aparelho. Tente novamente."
      );
      expect(listBalances).not.toHaveBeenCalled();
    }
  );

  it("com TypeError no servidor, segue dizendo que a conexão falhou", async () => {
    listBalances.mockRejectedValue(new TypeError("Failed to fetch"));

    const { result } = renderHook(() => useStockList("org"));

    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(result.current.state.error).toBe(
      "Não foi possível carregar o estoque: a conexão falhou. Tente novamente."
    );
    expect(readLocalCatalog).not.toHaveBeenCalled();
  });
});
