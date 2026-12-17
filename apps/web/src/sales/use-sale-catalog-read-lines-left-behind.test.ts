// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSaleCatalog } from "./use-sale-catalog";

const listBalances = vi.fn();
vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown, options: unknown) =>
        listBalances(input, options),
    },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
  },
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => false,
}));
vi.mock("../lib/current-organization-model", () => ({
  browserStorage: () => null,
}));
vi.mock("../lib/payment-profile-cache", () => ({
  readPaymentProfileCache: () => [],
  writePaymentProfileCache: () => undefined,
}));
vi.mock("../lib/sign-out", () => ({ isSigningOut: () => false }));

const CHECK_PERIOD_MS = 250;
const LONG_ENOUGH_FOR_THE_RETRIES_MS = 10_000;

const variantOf = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

function entry(
  variantId: string,
  quantity: number
): InventoryBalanceEntryReadModel {
  return {
    listPrice: "9.90",
    movingAverageCost: null,
    quantity,
    variantId,
    version: 1,
  } as unknown as InventoryBalanceEntryReadModel;
}

interface PendingCall {
  reject: (reason: unknown) => void;
  resolve: (value: { entries: InventoryBalanceEntryReadModel[] }) => void;
  signal: AbortSignal;
}

/** Every call stays open until the test settles it; an abort rejects it the way a cancelled fetch does. */
function openCalls(): PendingCall[] {
  const calls: PendingCall[] = [];
  listBalances.mockImplementation(
    (_input: unknown, options: { signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () =>
          reject(new TypeError("Failed to fetch"))
        );
        calls.push({ reject, resolve, signal: options.signal });
      })
  );
  return calls;
}

const onProfilesLoaded = () => undefined;

function mount() {
  return renderHook(() => useSaleCatalog("org", onProfilesLoaded));
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const stockOf = (view: ReturnType<typeof mount>, variantId: string) =>
  view.result.current.stock[variantId];

beforeEach(() => {
  listBalances.mockReset();
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useSaleCatalog.readLines com a tela que saiu", () => {
  it("aborta o signal do pedido, não tenta de novo e não escreve estoque nem preço", async () => {
    const calls = openCalls();
    const variantId = variantOf(1);
    const view = mount();
    let wanted = true;
    let answer: InventoryBalanceEntryReadModel[] | null | undefined;
    act(() => {
      view.result.current
        .readLines([variantId], () => wanted)
        .then((value) => {
          answer = value;
        });
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.signal.aborted).toBe(false);

    wanted = false;
    await advance(CHECK_PERIOD_MS);
    await advance(LONG_ENOUGH_FOR_THE_RETRIES_MS);

    expect(calls[0]?.signal.aborted).toBe(true);
    expect(listBalances).toHaveBeenCalledTimes(1);
    expect(answer).toBeNull();
    expect(stockOf(view, variantId)).toBeUndefined();
    expect(view.result.current.listPrices.current.size).toBe(0);
  });

  it("aborta o signal de todos os blocos quando a leitura tem mais de um", async () => {
    const calls = openCalls();
    const ids = Array.from({ length: 150 }, (_, index) => variantOf(index + 1));
    const view = mount();
    let wanted = true;
    act(() => {
      view.result.current.readLines(ids, () => wanted);
    });
    expect(calls).toHaveLength(2);

    wanted = false;
    await advance(CHECK_PERIOD_MS);
    await advance(LONG_ENOUGH_FOR_THE_RETRIES_MS);

    expect(calls.map(({ signal }) => signal.aborted)).toEqual([true, true]);
    expect(listBalances).toHaveBeenCalledTimes(2);
    expect(view.result.current.listPrices.current.size).toBe(0);
    expect(Object.keys(view.result.current.stock)).toEqual([]);
  });

  it("não escreve estoque nem preço quando o pedido responde depois de a tela sair", async () => {
    const calls = openCalls();
    const variantId = variantOf(1);
    const view = mount();
    let wanted = true;
    let answer: InventoryBalanceEntryReadModel[] | null | undefined;
    act(() => {
      view.result.current
        .readLines([variantId], () => wanted)
        .then((value) => {
          answer = value;
        });
    });
    wanted = false;

    await act(async () => {
      calls[0]?.resolve({ entries: [entry(variantId, 3)] });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(answer).toBeNull();
    expect(stockOf(view, variantId)).toBeUndefined();
    expect(view.result.current.listPrices.current.size).toBe(0);
  });

  it("não escreve nada quando o pedido falha depois de a tela sair", async () => {
    const calls = openCalls();
    const variantId = variantOf(1);
    const view = mount();
    let wanted = true;
    let answer: InventoryBalanceEntryReadModel[] | null | undefined;
    act(() => {
      view.result.current
        .readLines([variantId], () => wanted)
        .then((value) => {
          answer = value;
        });
    });
    wanted = false;

    await act(async () => {
      calls[0]?.reject(new Error("boom"));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(answer).toBeNull();
    expect(stockOf(view, variantId)).toBeUndefined();
  });

  it("não troca por erro uma linha que a releitura mais velha deixou carregando quando o pedido falha depois de a tela sair", async () => {
    const calls = openCalls();
    const variantId = variantOf(1);
    const view = mount();
    act(() => {
      view.result.current.refresh([variantId]);
    });
    expect(stockOf(view, variantId)).toEqual({ status: "loading" });
    let wanted = true;
    act(() => {
      view.result.current.readLines([variantId], () => wanted);
    });
    expect(calls).toHaveLength(2);
    wanted = false;

    await act(async () => {
      calls[1]?.reject(new Error("boom"));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(stockOf(view, variantId)).toEqual({ status: "loading" });
  });

  it("uma leitura mais nova do estoque não aborta o pedido e quem chamou recebe os itens", async () => {
    const calls = openCalls();
    const variantId = variantOf(1);
    const view = mount();
    let answer: InventoryBalanceEntryReadModel[] | null | undefined;
    act(() => {
      view.result.current
        .readLines([variantId], () => true)
        .then((value) => {
          answer = value;
        });
    });

    act(() => {
      view.result.current.resetStock();
    });
    await advance(CHECK_PERIOD_MS * 4);
    expect(calls[0]?.signal.aborted).toBe(false);

    await act(async () => {
      calls[0]?.resolve({ entries: [entry(variantId, 3)] });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(answer).toEqual([entry(variantId, 3)]);
    expect(listBalances).toHaveBeenCalledTimes(1);
  });

  it("sem o segundo parâmetro o pedido segue e a resposta entra no estoque", async () => {
    const calls = openCalls();
    const variantId = variantOf(1);
    const view = mount();
    let answer: InventoryBalanceEntryReadModel[] | null | undefined;
    act(() => {
      view.result.current.readLines([variantId]).then((value) => {
        answer = value;
      });
    });

    await advance(LONG_ENOUGH_FOR_THE_RETRIES_MS);
    expect(calls[0]?.signal.aborted).toBe(false);

    await act(async () => {
      calls[0]?.resolve({ entries: [entry(variantId, 3)] });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(answer).toEqual([entry(variantId, 3)]);
    const balance = stockOf(view, variantId);
    expect(balance?.status === "ready" && balance.value.quantity).toBe(3);
    expect(view.result.current.listPrices.current.get(variantId)).toBe("9.90");
  });
});
