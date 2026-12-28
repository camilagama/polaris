// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReadKeptEntry } from "./stock-held-row";
import type { StockListState } from "./stock-list-model";

const listBalances = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: (input: unknown) => listBalances(input) },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: () => Promise<T>) => read(),
}));

const onRead = vi.fn();
const entries: StockListState["entries"] = [];
const kept = { variantId: "variante-fora-da-lista" };

afterEach(cleanup);

describe("a releitura da linha mantida espera a lista", () => {
  it("não pede a variante com a lista carregando e pede uma vez com ela pronta", async () => {
    listBalances.mockResolvedValue({ entries: [kept], nextCursor: null });
    const { rerender } = renderHook(
      ({ status }: { status: StockListState["status"] }) =>
        useReadKeptEntry({
          entries,
          local: null,
          onRead,
          organizationId: "org",
          status,
          variantId: kept.variantId,
        }),
      { initialProps: { status: "loading" } }
    );
    expect(listBalances).not.toHaveBeenCalled();

    await act(async () => {
      rerender({ status: "ready" });
      await Promise.resolve();
    });

    expect(listBalances).toHaveBeenCalledTimes(1);
    expect(listBalances).toHaveBeenCalledWith(
      expect.objectContaining({ variantIds: [kept.variantId] })
    );
    expect(onRead).toHaveBeenCalledExactlyOnceWith(kept, false);
  });
});
