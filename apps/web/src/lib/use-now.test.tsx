// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNow } from "@/lib/use-now";

const START = new Date(2026, 9, 18, 10, 0, 0);

beforeEach(() => {
  vi.useFakeTimers({
    now: START,
    toFake: ["Date", "setInterval", "clearInterval"],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useNow", () => {
  it("starts at the time of now", () => {
    const { result } = renderHook(() => useNow(60_000));
    expect(result.current).toBeInstanceOf(Date);
    expect(result.current.getTime()).toBe(START.getTime());
  });

  it("gives another Date once intervalMs has passed, and again at each interval", () => {
    const { result } = renderHook(() => useNow(60_000));
    const first = result.current;

    act(() => {
      vi.advanceTimersByTime(59_999);
    });
    expect(result.current).toBe(first);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).not.toBe(first);
    expect(result.current.getTime()).toBe(START.getTime() + 60_000);

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current.getTime()).toBe(START.getTime() + 120_000);
  });

  it("refreshes right away when the tab becomes visible again", () => {
    const { result } = renderHook(() => useNow(60_000));
    vi.setSystemTime(new Date(2026, 9, 18, 12, 30, 0));
    expect(result.current.getTime()).toBe(START.getTime());

    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.getTime()).toBe(
      new Date(2026, 9, 18, 12, 30, 0).getTime()
    );
  });

  it("unmounting clears the interval and takes the listener off", () => {
    const clear = vi.spyOn(window, "clearInterval");
    const remove = vi.spyOn(document, "removeEventListener");
    const add = vi.spyOn(document, "addEventListener");
    const { unmount } = renderHook(() => useNow(60_000));
    expect(add).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(clear).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    const added = add.mock.calls.find(([type]) => type === "visibilitychange");
    expect(remove).toHaveBeenCalledWith("visibilitychange", added?.[1]);
  });

  it("an event after unmounting does not touch the old hook", () => {
    const { result, unmount } = renderHook(() => useNow(60_000));
    const last = result.current;
    unmount();
    vi.setSystemTime(new Date(2026, 9, 18, 15, 0, 0));
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(120_000);
    expect(result.current).toBe(last);
  });

  it("changing intervalMs restarts the interval at the new pace", () => {
    const { result, rerender } = renderHook(({ ms }) => useNow(ms), {
      initialProps: { ms: 60_000 },
    });
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    rerender({ ms: 10_000 });
    expect(vi.getTimerCount()).toBe(1);
    const before = result.current;

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current).not.toBe(before);
    expect(result.current.getTime()).toBe(START.getTime() + 40_000);
  });
});
