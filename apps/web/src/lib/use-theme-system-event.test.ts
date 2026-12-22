// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTheme } from "@/lib/use-theme";

const DARK = "(prefers-color-scheme: dark)";

type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();
let systemDark = false;
const originalMatchMedia = window.matchMedia;

function listenersOf(type: string): Set<Listener> {
  let set = listeners.get(type);
  if (!set) {
    set = new Set();
    listeners.set(type, set);
  }
  return set;
}

function dispatch(type: string) {
  act(() => {
    for (const listener of [...listenersOf(type)]) {
      listener();
    }
  });
}

const isDark = () => document.documentElement.classList.contains("dark");

beforeEach(() => {
  listeners.clear();
  systemDark = false;
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (media: string) => ({
      addEventListener: (type: string, listener: Listener) => {
        listenersOf(type).add(listener);
      },
      get matches() {
        return media === DARK && systemDark;
      },
      removeEventListener: (type: string, listener: Listener) => {
        listenersOf(type).delete(listener);
      },
    }),
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: originalMatchMedia,
    writable: true,
  });
});

describe("useTheme following the system", () => {
  it("turns dark when the system emits a change event", () => {
    renderHook(() => useTheme());
    expect(isDark()).toBe(false);
    systemDark = true;
    dispatch("change");
    expect(isDark()).toBe(true);
    systemDark = false;
    dispatch("change");
    expect(isDark()).toBe(false);
  });

  it("listens only to the change event, and leaves nothing behind on unmount", () => {
    const { unmount } = renderHook(() => useTheme());
    expect(
      [...listeners.keys()].filter((type) => listenersOf(type).size)
    ).toEqual(["change"]);
    unmount();
    expect(listenersOf("change").size).toBe(0);
  });
});
