// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const STORAGE_KEY = "polaris-valores";

async function loadHook() {
  vi.resetModules();
  const module = await import("./hidden-values");
  return module.useHiddenValues;
}

function otherTabWrites(key: string | null, newValue: string | null) {
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
  });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("useHiddenValues", () => {
  it("reads the choice kept on the device at the first use", async () => {
    window.localStorage.setItem(STORAGE_KEY, "escondidos");
    const useHidden = await loadHook();
    const hidden = renderHook(() => useHidden());
    expect(hidden.result.current[0]).toBe(true);
    hidden.unmount();

    window.localStorage.clear();
    const useShown = await loadHook();
    const shown = renderHook(() => useShown());
    expect(shown.result.current[0]).toBe(false);
  });

  it("changes every component at once and keeps the choice on the device", async () => {
    const useHiddenValues = await loadHook();
    const first = renderHook(() => useHiddenValues());
    const second = renderHook(() => useHiddenValues());
    expect(first.result.current[0]).toBe(false);
    expect(second.result.current[0]).toBe(false);

    act(() => first.result.current[1](true));
    expect(first.result.current[0]).toBe(true);
    expect(second.result.current[0]).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("escondidos");

    act(() => second.result.current[1](false));
    expect(first.result.current[0]).toBe(false);
    expect(second.result.current[0]).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("follows the other tab when the event carries the key of the choice", async () => {
    const useHiddenValues = await loadHook();
    const { result } = renderHook(() => useHiddenValues());
    expect(result.current[0]).toBe(false);

    window.localStorage.setItem(STORAGE_KEY, "escondidos");
    otherTabWrites(STORAGE_KEY, "escondidos");
    expect(result.current[0]).toBe(true);

    window.localStorage.removeItem(STORAGE_KEY);
    otherTabWrites(STORAGE_KEY, null);
    expect(result.current[0]).toBe(false);
  });

  it("ignores a storage event from another tab about another key", async () => {
    const useHiddenValues = await loadHook();
    const { result } = renderHook(() => useHiddenValues());
    expect(result.current[0]).toBe(false);

    window.localStorage.setItem(STORAGE_KEY, "escondidos");
    otherTabWrites("polaris-tema", "escuro");
    expect(result.current[0]).toBe(false);
  });

  it("rereads the choice when the other tab clears the whole storage", async () => {
    const useHiddenValues = await loadHook();
    const { result } = renderHook(() => useHiddenValues());
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);

    window.localStorage.clear();
    otherTabWrites(null, null);
    expect(result.current[0]).toBe(false);
  });

  it("releases the storage listener it added when the component unmounts", async () => {
    const useHiddenValues = await loadHook();
    const adding = vi.spyOn(window, "addEventListener");
    const removing = vi.spyOn(window, "removeEventListener");

    const { unmount } = renderHook(() => useHiddenValues());
    const added = adding.mock.calls.filter(([type]) => type === "storage");
    expect(added).toHaveLength(1);
    expect(removing).not.toHaveBeenCalledWith("storage", expect.any(Function));

    unmount();
    const removed = removing.mock.calls.filter(([type]) => type === "storage");
    expect(removed).toHaveLength(1);
    expect(removed[0]?.[1]).toBe(added[0]?.[1]);
  });
});
