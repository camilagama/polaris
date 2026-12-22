// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useReceiptImport } from "./use-receipt-import";

const SALES_DAY = new Date("2026-12-19T15:00:00Z");
const HEADER = "Nome;Quantidade;Custo de cada unidade";
const BALANCES_PAGE_SIZE = 100;
const BUSY_UNTIL = 1_800_000_000_000;

const listBalances = vi.fn();
const runImport = vi.fn();

vi.mock("../../lib/current-organization", () => {
  const organization = { role: "owner", timezone: "America/Sao_Paulo" };
  return {
    useCurrentOrganization: () => ({
      billingSelfService: true,
      organization,
      organizationId: "org-a",
    }),
  };
});
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown, options: unknown) =>
        listBalances(input, options),
      receiveStock: vi.fn(),
    },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: (...args: unknown[]) => runImport(...args),
}));

interface RunOptions {
  onPause: (resumeAt: number | null) => void;
}

const entry = {
  isDefaultVariant: true,
  movingAverageCost: "10.00",
  productId: "0199c2d0-0000-7000-8000-000000000001",
  productName: "Camiseta",
  productStatus: "active" as const,
  quantity: 5,
  values: [],
  variantId: "0199c2d0-0000-7000-9000-000000000001",
  version: 1,
};

const csv = () =>
  new File([`${HEADER}\nCamiseta;3;10,00\n`], "reposicao.csv", {
    type: "text/csv",
  });

type Hook = ReturnType<
  typeof renderHook<ReturnType<typeof useReceiptImport>, unknown>
>;

function mount(): Hook {
  return renderHook(() => useReceiptImport({ online: true }));
}

async function reachPreview(hook: Hook) {
  act(() => hook.result.current[1].chooseFile(csv()));
  act(() => hook.result.current[1].readFile());
  await waitFor(() => expect(hook.result.current[0].step.kind).toBe("preview"));
}

async function startRun(hook: Hook) {
  await reachPreview(hook);
  act(() => hook.result.current[1].confirm());
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  listBalances.mockReset();
  runImport.mockReset();
});

describe("the entry on its way, as the screen reads it", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: SALES_DAY, toFake: ["Date"] });
    listBalances.mockResolvedValue({ entries: [entry], nextCursor: null });
  });

  it("asks for the balances a page of 100 at a time, every variant", async () => {
    const hook = mount();
    await reachPreview(hook);
    expect(listBalances).toHaveBeenCalledTimes(1);
    expect(listBalances.mock.calls[0]?.[0]).toMatchObject({
      limit: BALANCES_PAGE_SIZE,
      organizationId: "org-a",
      productStatus: "all",
    });
  });

  it("sends again twice by itself when a run stops with no answer, then waits for the person", async () => {
    runImport.mockResolvedValue({
      error: new Error("network"),
      kind: "interrupted",
    });
    const hook = mount();
    await startRun(hook);
    await waitFor(() =>
      expect(hook.result.current[0].step.kind).toBe("paused")
    );
    expect(runImport).toHaveBeenCalledTimes(3);
    expect(hook.result.current[0].step).toEqual({
      kind: "paused",
      pause: { kind: "interrupted" },
    });
  });

  it("shows the wait of the platform with its hour and goes back to running when it ends", async () => {
    let options: RunOptions | undefined;
    runImport.mockImplementation((_run: unknown, given: RunOptions) => {
      options = given;
      return new Promise(() => undefined);
    });
    const hook = mount();
    await startRun(hook);
    await waitFor(() => expect(options).toBeDefined());
    act(() => options?.onPause(BUSY_UNTIL));
    expect(hook.result.current[0].step).toEqual({
      kind: "paused_busy",
      resumeAt: BUSY_UNTIL,
    });
    act(() => options?.onPause(null));
    expect(hook.result.current[0].step).toEqual({ kind: "running" });
  });

  it("ignores a wait announced by a run the dialog already started over", async () => {
    let options: RunOptions | undefined;
    runImport.mockImplementation((_run: unknown, given: RunOptions) => {
      options = given;
      return new Promise(() => undefined);
    });
    const hook = mount();
    await startRun(hook);
    await waitFor(() => expect(options).toBeDefined());
    act(() => hook.result.current[1].reset());
    expect(hook.result.current[0].step).toEqual({ kind: "file" });
    act(() => options?.onPause(BUSY_UNTIL));
    expect(hook.result.current[0].step).toEqual({ kind: "file" });
  });
});

describe("a read of the balances that nobody waits for any more", () => {
  const signals: AbortSignal[] = [];

  beforeEach(() => {
    signals.length = 0;
    vi.useFakeTimers({
      now: SALES_DAY,
      toFake: ["Date", "setInterval", "clearInterval"],
    });
    listBalances.mockImplementation(
      (_input: unknown, options: { signal: AbortSignal }) => {
        signals.push(options.signal);
        return new Promise(() => undefined);
      }
    );
  });

  async function readingHook() {
    const hook = mount();
    act(() => hook.result.current[1].chooseFile(csv()));
    act(() => hook.result.current[1].readFile());
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(250);
    expect(signals[0]?.aborted).toBe(false);
    return hook;
  }

  it("is cancelled when the dialog starts over", async () => {
    const hook = await readingHook();
    act(() => hook.result.current[1].reset());
    await vi.advanceTimersByTimeAsync(250);
    expect(signals[0]?.aborted).toBe(true);
  });

  it("is cancelled when the page leaves", async () => {
    const hook = await readingHook();
    hook.unmount();
    await vi.advanceTimersByTimeAsync(250);
    expect(signals[0]?.aborted).toBe(true);
  });
});
