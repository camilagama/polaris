// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStockThreshold } from "./use-stock-threshold";

const FIRST_ID = "0199c2d0-0000-7000-8000-00000000a001";
const SECOND_ID = "0199c2d0-0000-7000-8000-00000000a002";

const client = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("../lib/orpc", () => ({
  orpcClient: { stockSettings: { get: client.get } },
}));

beforeEach(() => {
  window.localStorage.clear();
  client.get.mockReset();
});
afterEach(cleanup);

describe("o limite do aviso de estoque baixo ao trocar de loja", () => {
  it("a resposta atrasada da loja que saiu não derruba o limite da loja atual", async () => {
    let answerFirst: (settings: { lowStockThreshold: number }) => void = () =>
      undefined;
    client.get.mockImplementation(
      ({ organizationId }: { organizationId: string }) =>
        organizationId === FIRST_ID
          ? new Promise((resolve) => {
              answerFirst = resolve;
            })
          : Promise.resolve({ lowStockThreshold: 7 })
    );
    const { result, rerender } = renderHook(
      ({ organizationId }: { organizationId: string }) =>
        useStockThreshold(organizationId, true),
      { initialProps: { organizationId: FIRST_ID } }
    );
    await waitFor(() => expect(client.get).toHaveBeenCalledTimes(1));

    rerender({ organizationId: SECOND_ID });
    await waitFor(() => expect(result.current.lowStockThreshold).toBe(7));
    expect(result.current.settled).toBe(true);

    await act(async () => {
      answerFirst({ lowStockThreshold: 3 });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current).toEqual({
      lowStockThreshold: 7,
      read: true,
      settled: true,
    });
  });
});
