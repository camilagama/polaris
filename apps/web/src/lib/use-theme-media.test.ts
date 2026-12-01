// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "@/lib/breakpoints";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import { useIsMobile, useMediaQuery } from "@/lib/use-mobile";
import { useTheme } from "@/lib/use-theme";

const DARK = "(prefers-color-scheme: dark)";

type Listener = () => void;

interface FakeQuery {
  addEventListener: ReturnType<typeof vi.fn>;
  listeners: Set<Listener>;
  matches: boolean;
  removeEventListener: ReturnType<typeof vi.fn>;
}

const queries = new Map<string, FakeQuery>();
const initial = new Map<string, boolean>();
const originalMatchMedia = window.matchMedia;

function queryOf(media: string): FakeQuery {
  let query = queries.get(media);
  if (!query) {
    const listeners = new Set<Listener>();
    query = {
      addEventListener: vi.fn((_type: string, listener: Listener) => {
        listeners.add(listener);
      }),
      listeners,
      matches: initial.get(media) ?? false,
      removeEventListener: vi.fn((_type: string, listener: Listener) => {
        listeners.delete(listener);
      }),
    };
    queries.set(media, query);
  }
  return query;
}

function fire(media: string, matches: boolean) {
  const query = queryOf(media);
  query.matches = matches;
  act(() => {
    for (const listener of [...query.listeners]) {
      listener();
    }
  });
}

const isDark = () => document.documentElement.classList.contains("dark");

beforeEach(() => {
  queries.clear();
  initial.clear();
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (media: string) => queryOf(media),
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

describe("useTheme", () => {
  it("starts from the stored choice", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "escuro");
    const { result } = renderHook(() => useTheme());
    expect(result.current[0]).toBe("escuro");
    expect(isDark()).toBe(true);
  });

  it.each([false, true])(
    "starts as the system, which is dark: %s, when nothing is stored",
    (dark) => {
      initial.set(DARK, dark);
      const { result } = renderHook(() => useTheme());
      expect(result.current[0]).toBe("sistema");
      expect(isDark()).toBe(dark);
    }
  );

  it("choosing saves the word, and choosing the system erases the key", () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current[1]("escuro"));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("escuro");
    expect(result.current[0]).toBe("escuro");
    expect(isDark()).toBe(true);

    queryOf(DARK).matches = true;
    act(() => result.current[1]("claro"));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("claro");
    expect(result.current[0]).toBe("claro");
    expect(isDark()).toBe(false);

    act(() => result.current[1]("sistema"));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(result.current[0]).toBe("sistema");
    expect(isDark()).toBe(true);
  });

  it("the system theme follows prefers-color-scheme live", () => {
    renderHook(() => useTheme());
    expect(isDark()).toBe(false);
    fire(DARK, true);
    expect(isDark()).toBe(true);
    fire(DARK, false);
    expect(isDark()).toBe(false);
  });

  it.each(["claro", "escuro"] as const)(
    "%s does not subscribe to the system",
    (choice) => {
      window.localStorage.setItem(THEME_STORAGE_KEY, choice);
      renderHook(() => useTheme());
      expect(queryOf(DARK).addEventListener).not.toHaveBeenCalled();
      const before = isDark();
      fire(DARK, !before);
      expect(isDark()).toBe(choice === "escuro");
    }
  );

  it("leaving the system withdraws the very listener it added, and the system stops mattering", () => {
    const { result } = renderHook(() => useTheme());
    const query = queryOf(DARK);
    expect(query.addEventListener).toHaveBeenCalledTimes(1);
    const added = query.addEventListener.mock.calls[0]?.[1];

    act(() => result.current[1]("claro"));
    expect(query.removeEventListener).toHaveBeenCalledTimes(1);
    expect(query.removeEventListener.mock.calls[0]?.[1]).toBe(added);
    expect(query.listeners.size).toBe(0);

    fire(DARK, true);
    expect(isDark()).toBe(false);
  });
});

describe("useMediaQuery", () => {
  it("answers from the first render, follows changes and withdraws its listener on unmount", () => {
    initial.set("(min-width: 1px)", true);
    const seen: boolean[] = [];
    const { unmount } = renderHook(() => {
      const value = useMediaQuery("(min-width: 1px)");
      seen.push(value);
      return value;
    });
    expect(seen[0]).toBe(true);

    fire("(min-width: 1px)", false);
    expect(seen.at(-1)).toBe(false);

    const query = queryOf("(min-width: 1px)");
    const added = query.addEventListener.mock.calls[0]?.[1];
    expect(query.removeEventListener).not.toHaveBeenCalled();
    unmount();
    expect(query.removeEventListener).toHaveBeenCalledTimes(1);
    expect(query.removeEventListener.mock.calls[0]?.[1]).toBe(added);
    expect(query.listeners.size).toBe(0);
  });
});

describe("useIsMobile", () => {
  it("is the phone query, from the first render and as it changes", () => {
    initial.set(PHONE_QUERY, true);
    const seen: boolean[] = [];
    renderHook(() => {
      const value = useIsMobile();
      seen.push(value);
      return value;
    });
    expect(seen[0]).toBe(true);
    expect(queries.has(PHONE_QUERY)).toBe(true);

    fire(PHONE_QUERY, false);
    expect(seen.at(-1)).toBe(false);
    fire(PHONE_QUERY, true);
    expect(seen.at(-1)).toBe(true);
  });

  it("a largura que muda entre o primeiro render e o efeito vale logo, sem esperar o evento", () => {
    initial.set(PHONE_QUERY, true);
    let calls = 0;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (media: string) => {
        calls += 1;
        if (calls === 2) {
          queryOf(media).matches = false;
        }
        return queryOf(media);
      },
      writable: true,
    });
    const seen: boolean[] = [];
    renderHook(() => {
      const value = useIsMobile();
      seen.push(value);
      return value;
    });

    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });
});
