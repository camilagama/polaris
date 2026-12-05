// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDebouncedValue } from "@/lib/use-debounced-value";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("useDebouncedValue", () => {
  it("returns the initial value at once, with no timer needed", () => {
    const { result } = renderHook(() => useDebouncedValue("a", 300));
    expect(result.current).toBe("a");
  });

  it("changes only after delayMs without a new change", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, 300),
      { initialProps: { value: "a" } }
    );
    rerender({ value: "b" });
    expect(result.current).toBe("a");
    advance(299);
    expect(result.current).toBe("a");
    advance(1);
    expect(result.current).toBe("b");
  });

  it("counts the delay from the last change", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, 300),
      { initialProps: { value: "a" } }
    );
    rerender({ value: "b" });
    advance(200);
    rerender({ value: "c" });
    advance(200);
    expect(result.current).toBe("a");
    advance(99);
    expect(result.current).toBe("a");
    advance(1);
    expect(result.current).toBe("c");
  });

  it("never shows the value that was replaced before the delay ended", () => {
    const seen: string[] = [];
    const { rerender } = renderHook(
      ({ value }) => {
        const out = useDebouncedValue(value, 300);
        seen.push(out);
        return out;
      },
      { initialProps: { value: "a" } }
    );
    rerender({ value: "b" });
    advance(100);
    rerender({ value: "c" });
    advance(300);
    expect(seen).not.toContain("b");
    expect(seen.at(-1)).toBe("c");
  });

  it("changing a value drops the pending timer instead of piling timers up", () => {
    const { rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, 300),
      { initialProps: { value: 1 } }
    );
    rerender({ value: 2 });
    rerender({ value: 3 });
    rerender({ value: 4 });
    expect(vi.getTimerCount()).toBe(1);
  });

  it("unmounting clears the timer, so no state is set afterwards", () => {
    const clear = vi.spyOn(window, "clearTimeout");
    const { result, rerender, unmount } = renderHook(
      ({ value }) => useDebouncedValue(value, 300),
      { initialProps: { value: "a" } }
    );
    rerender({ value: "b" });
    expect(vi.getTimerCount()).toBe(1);
    clear.mockClear();

    unmount();

    expect(clear).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    advance(1000);
    expect(result.current).toBe("a");
  });

  it("changing delayMs restarts the wait with the new delay", () => {
    const { result, rerender } = renderHook(
      ({ delay }) => useDebouncedValue("x", delay),
      { initialProps: { delay: 300 } }
    );
    rerender({ delay: 50 });
    expect(vi.getTimerCount()).toBe(1);
    advance(50);
    expect(result.current).toBe("x");
  });
});
