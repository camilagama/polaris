// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHistoryPeriodTotal } from "./use-history-period-total";

const periodSummary = vi.fn();

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: {
      periodSummary: (input: unknown, options: unknown) =>
        periodSummary(input, options),
    },
  },
}));

const ORGANIZATION = "0199c2d0-0000-7000-8000-00000000a001";
const OCTOBER = { from: "2026-10-01", to: "2026-10-14" };
const NOVEMBER = { from: "2026-11-01", to: "2026-11-10" };

const signalOf = (call: number): AbortSignal => {
  const options = periodSummary.mock.calls[call]?.at(1) as
    | { signal: AbortSignal }
    | undefined;
  if (!options) {
    throw new Error("the call carried no options");
  }
  return options.signal;
};

/** A read that never answers by itself: it only ends when its signal aborts. */
const hangsUntilAborted = (_input: unknown, options: { signal: AbortSignal }) =>
  new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () =>
      reject(options.signal.reason)
    );
  });

const settle = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  periodSummary.mockReset();
  periodSummary.mockImplementation(hangsUntilAborted);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useHistoryPeriodTotal: a leitura deixada para trás é cancelada", () => {
  it("sair da tela cancela a leitura do total em curso", async () => {
    const { unmount } = renderHook(() =>
      useHistoryPeriodTotal(ORGANIZATION, OCTOBER, 0)
    );
    await settle(0);
    const left = signalOf(0);
    expect(left.aborted).toBe(false);

    unmount();
    await settle(300);

    expect(left.aborted).toBe(true);
  });

  it("trocar o período cancela a leitura do período antigo e deixa a nova correr", async () => {
    const { rerender } = renderHook(
      (props: { period: typeof OCTOBER }) =>
        useHistoryPeriodTotal(ORGANIZATION, props.period, 0),
      { initialProps: { period: OCTOBER } }
    );
    await settle(0);
    const old = signalOf(0);

    rerender({ period: NOVEMBER });
    await settle(300);

    expect(periodSummary).toHaveBeenCalledTimes(2);
    expect(old.aborted).toBe(true);
    expect(signalOf(1).aborted).toBe(false);
  });
});
