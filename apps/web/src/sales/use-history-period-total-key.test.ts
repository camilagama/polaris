// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHistoryPeriodTotal } from "./use-history-period-total";

const periodSummary = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: {
      periodSummary: (input: unknown) => periodSummary(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const STORE_A = "0199c2d0-0000-7000-8000-00000000a001";
const STORE_B = "0199c2d0-0000-7000-8000-00000000b002";
const OCTOBER_TO_14 = { from: "2026-10-01", to: "2026-10-14" };
const OCTOBER_TO_15 = { from: "2026-10-01", to: "2026-10-15" };
const SEPTEMBER_TO_14 = { from: "2026-09-01", to: "2026-10-14" };

const summary = (netSales: string, salesCount: number) => ({
  cards: { netSales, salesCount },
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

interface Props {
  organizationId: string;
  period: { from: string; to: string };
}

function mount(props: Props) {
  return renderHook(
    ({ organizationId, period }: Props) =>
      useHistoryPeriodTotal(organizationId, period, 0),
    { initialProps: props }
  );
}

beforeEach(() => {
  periodSummary.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("useHistoryPeriodTotal: a total read for one question is never shown under another", () => {
  it("another store with the same period shows loading, not the first store's total", async () => {
    const other = deferred<ReturnType<typeof summary>>();
    periodSummary
      .mockResolvedValueOnce(summary("1000.00", 10))
      .mockReturnValueOnce(other.promise);
    const view = mount({ organizationId: STORE_A, period: OCTOBER_TO_14 });
    await waitFor(() => expect(view.result.current.status).toBe("ready"));

    view.rerender({ organizationId: STORE_B, period: OCTOBER_TO_14 });

    expect(view.result.current).toEqual({ status: "loading" });
    expect(periodSummary).toHaveBeenLastCalledWith({
      from: "2026-10-01",
      organizationId: STORE_B,
      to: "2026-10-14",
    });
    act(() => {
      other.resolve(summary("20.00", 2));
    });
    await waitFor(() =>
      expect(view.result.current).toEqual({
        netSales: "20.00",
        salesCount: 2,
        status: "ready",
      })
    );
  });

  it("the same start with another end shows loading, not the total of the shorter period", async () => {
    const longer = deferred<ReturnType<typeof summary>>();
    periodSummary
      .mockResolvedValueOnce(summary("1000.00", 10))
      .mockReturnValueOnce(longer.promise);
    const view = mount({ organizationId: STORE_A, period: OCTOBER_TO_14 });
    await waitFor(() => expect(view.result.current.status).toBe("ready"));

    view.rerender({ organizationId: STORE_A, period: OCTOBER_TO_15 });

    expect(view.result.current).toEqual({ status: "loading" });
    act(() => {
      longer.resolve(summary("1100.00", 11));
    });
    await waitFor(() =>
      expect(view.result.current).toEqual({
        netSales: "1100.00",
        salesCount: 11,
        status: "ready",
      })
    );
  });

  it("another start with the same end shows loading, not the total of the other period", async () => {
    const wider = deferred<ReturnType<typeof summary>>();
    periodSummary
      .mockResolvedValueOnce(summary("1000.00", 10))
      .mockReturnValueOnce(wider.promise);
    const view = mount({ organizationId: STORE_A, period: OCTOBER_TO_14 });
    await waitFor(() => expect(view.result.current.status).toBe("ready"));

    view.rerender({ organizationId: STORE_A, period: SEPTEMBER_TO_14 });

    expect(view.result.current).toEqual({ status: "loading" });
    act(() => {
      wider.resolve(summary("2500.00", 25));
    });
    await waitFor(() =>
      expect(view.result.current).toEqual({
        netSales: "2500.00",
        salesCount: 25,
        status: "ready",
      })
    );
  });
});
