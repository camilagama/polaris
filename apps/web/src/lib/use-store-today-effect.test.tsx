// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORE_TODAY_TICK_MS, useStoreToday } from "./use-store-today";

const SAO_PAULO = "America/Sao_Paulo";
const KIRITIMATI = "Pacific/Kiritimati";

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-01T02:30:00Z"),
    toFake: ["Date", "setInterval", "clearInterval"],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("useStoreToday with the real React effect", () => {
  it("never renders a day other than the store's, not even the first render", () => {
    vi.setSystemTime(new Date("2026-11-01T15:00:00Z"));
    const seen: string[] = [];
    renderHook(() => {
      const today = useStoreToday(KIRITIMATI);
      seen.push(today);
      return today;
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set(["2026-11-02"]));
  });

  it("reads the day again at once when the store's zone arrives or changes", () => {
    const { result, rerender } = renderHook(
      ({ zone }: { zone: string | null }) => useStoreToday(zone),
      { initialProps: { zone: "UTC" as string | null } }
    );
    expect(result.current).toBe("2026-11-01");
    rerender({ zone: SAO_PAULO });
    expect(result.current).toBe("2026-10-31");
  });

  it("the minute tick reads with the zone of the latest render", () => {
    const { result, rerender } = renderHook(
      ({ zone }: { zone: string | null }) => useStoreToday(zone),
      { initialProps: { zone: "UTC" as string | null } }
    );
    rerender({ zone: SAO_PAULO });
    expect(result.current).toBe("2026-10-31");
    vi.setSystemTime(new Date("2026-11-02T01:00:00Z"));
    act(() => {
      vi.advanceTimersByTime(STORE_TODAY_TICK_MS);
    });
    expect(result.current).toBe("2026-11-01");
  });

  it("a tab that becomes visible reads the day again (visibilitychange)", () => {
    const { result } = renderHook(() => useStoreToday(SAO_PAULO));
    expect(result.current).toBe("2026-10-31");
    vi.setSystemTime(new Date("2026-11-03T12:00:00Z"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe("2026-11-03");
  });

  it("unmounting stops the timer and removes the very listener it added", () => {
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const { unmount } = renderHook(() => useStoreToday(SAO_PAULO));
    expect(vi.getTimerCount()).toBe(1);
    const added = add.mock.calls.find(
      ([type]) => type === "visibilitychange"
    )?.[1];
    expect(added).toBeTypeOf("function");
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(remove).toHaveBeenCalledWith("visibilitychange", added);
  });
});
