// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "@/lib/breakpoints";
import { useIsMobile, useMediaQuery } from "@/lib/use-mobile";

type Listener = () => void;

interface FakeQuery {
  addEventListener: ReturnType<typeof vi.fn>;
  listeners: Set<Listener>;
  matches: boolean;
  removeEventListener: ReturnType<typeof vi.fn>;
}

const queries = new Map<string, FakeQuery>();
const asked: string[] = [];
const matching = new Set<string>();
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
      matches: matching.has(media),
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

function setMatchMedia(value: unknown) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value,
    writable: true,
  });
}

beforeEach(() => {
  queries.clear();
  asked.length = 0;
  matching.clear();
  setMatchMedia((media: string) => {
    asked.push(media);
    return queryOf(media);
  });
});

afterEach(() => {
  cleanup();
  setMatchMedia(originalMatchMedia);
});

describe("useMediaQuery", () => {
  const MEDIA = "(max-width: 500px)";

  it.each([true, false])(
    "the very first render already reads matches (%s), with no pass through the other value",
    (matches) => {
      if (matches) {
        matching.add(MEDIA);
      }
      const seen: boolean[] = [];
      renderHook(() => {
        const value = useMediaQuery(MEDIA);
        seen.push(value);
        return value;
      });
      expect(seen[0]).toBe(matches);
      expect(new Set(seen)).toEqual(new Set([matches]));
    }
  );

  it("follows the change event of the query", () => {
    matching.add(MEDIA);
    const { result } = renderHook(() => useMediaQuery(MEDIA));
    expect(result.current).toBe(true);
    fire(MEDIA, false);
    expect(result.current).toBe(false);
    fire(MEDIA, true);
    expect(result.current).toBe(true);
  });

  it("leaving the screen removes the listener it added", () => {
    const { unmount } = renderHook(() => useMediaQuery(MEDIA));
    const query = queryOf(MEDIA);
    expect(query.addEventListener).toHaveBeenCalledWith(
      "change",
      expect.any(Function)
    );
    expect(query.listeners.size).toBe(1);
    const [, added] = query.addEventListener.mock.calls[0] as [
      string,
      Listener,
    ];
    unmount();
    expect(query.removeEventListener).toHaveBeenCalledWith("change", added);
    expect(query.listeners.size).toBe(0);
  });

  it("changing the query subscribes to the new one, reads its value and lets go of the old one", () => {
    const other = "(max-width: 900px)";
    matching.add(other);
    const { result, rerender } = renderHook(
      ({ media }) => useMediaQuery(media),
      { initialProps: { media: MEDIA } }
    );
    const old = queryOf(MEDIA);
    expect(result.current).toBe(false);
    expect(old.listeners.size).toBe(1);

    rerender({ media: other });
    const next = queryOf(other);
    expect(result.current).toBe(true);
    expect(old.listeners.size).toBe(0);
    expect(next.listeners.size).toBe(1);
  });
});

describe("useIsMobile", () => {
  it("asks for the phone query and nothing else", () => {
    renderHook(() => useIsMobile());
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked)).toEqual(new Set([PHONE_QUERY]));
  });

  it("is true on the first render when the phone query matches, then follows the change", () => {
    matching.add(PHONE_QUERY);
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);
    fire(PHONE_QUERY, false);
    expect(result.current).toBe(false);
  });
});
