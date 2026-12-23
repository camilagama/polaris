// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStockAttention } from "./use-stock-attention";

const listBalances = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown, options?: unknown) =>
        listBalances(input, options),
    },
  },
}));
vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));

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

function signals(): (AbortSignal | undefined)[] {
  return listBalances.mock.calls.map(
    ([, options]) => (options as { signal?: AbortSignal } | undefined)?.signal
  );
}

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  listBalances.mockReset();
  listBalances.mockImplementation(hangsUntilAborted);
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Estoque, as contagens de "Precisa de ação" que a tela já não quer', () => {
  it("sair com as três leituras no ar cancela o signal de cada uma", async () => {
    const { unmount } = renderHook(() => useStockAttention("org", true, 0, 5));
    await settle();
    expect(signals().map((signal) => signal?.aborted)).toEqual([
      false,
      false,
      false,
    ]);

    unmount();
    await settle(10_000);

    expect(signals().map((signal) => signal?.aborted)).toEqual([
      true,
      true,
      true,
    ]);
  });
});
