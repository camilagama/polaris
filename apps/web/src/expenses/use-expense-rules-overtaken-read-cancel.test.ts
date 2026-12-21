// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExpenseRules } from "./use-expense-rules";

const listRules = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      listRules: (input: unknown, options: { signal: AbortSignal }) =>
        listRules(input, options),
    },
  },
}));

/** How often a read in progress asks the screen whether it still wants the answer (lib/read-with-retry.ts). */
const CURRENT_CHECK_MS = 250;

/** Longer than every wait before a retry (1.5 s and 4 s, up to 20% more each), so a retry would have started by then. */
const PAST_EVERY_RETRY_WAIT_MS = 7000;

/** A read that never answers by itself: it only ends when the screen cancels it, as a call on the network would. */
function pendingUntilCancelled(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () =>
      reject(new DOMException("read_left_behind", "AbortError"))
    );
  });
}

const signals: AbortSignal[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  signals.length = 0;
  listRules.mockReset();
  listRules.mockImplementation(
    (_input: unknown, { signal }: { signal: AbortSignal }) => {
      signals.push(signal);
      return pendingUntilCancelled(signal);
    }
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Recorrentes reads its rules again after a conflict while a slow read may still be going: the slow one is no longer
// wanted, so it is cancelled (and never tried again), while the read that took its place goes on.
describe("useExpenseRules: a read that a newer reload overtook", () => {
  it("is cancelled at the next look of the screen, and the newer read is left to finish", async () => {
    const { result } = renderHook(() => useExpenseRules("org-a", true));
    expect(signals).toHaveLength(1);

    act(() => {
      result.current.reload().catch(() => undefined);
    });
    expect(signals).toHaveLength(2);
    expect(signals[0]?.aborted).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(CURRENT_CHECK_MS * 2);
    });

    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAST_EVERY_RETRY_WAIT_MS);
    });

    expect(signals).toHaveLength(2);
    expect(listRules).toHaveBeenCalledTimes(2);
  });
});
