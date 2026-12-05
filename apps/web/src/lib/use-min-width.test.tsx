// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMinWidth } from "@/lib/use-min-width";

const clientSnapshots = vi.hoisted(() => [] as boolean[]);

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useSyncExternalStore: ((subscribe, getSnapshot, getServerSnapshot) => {
      clientSnapshots.push(Boolean(getSnapshot()));
      return actual.useSyncExternalStore(
        subscribe,
        getSnapshot,
        getServerSnapshot
      );
    }) as typeof actual.useSyncExternalStore,
  };
});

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
  clientSnapshots.length = 0;
  asked.length = 0;
  matching.clear();
  setMatchMedia((media: string) => {
    asked.push(media);
    return queryOf(media);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setMatchMedia(originalMatchMedia);
});

describe("useMinWidth", () => {
  it("asks for a min-width query of the given width", () => {
    renderHook(() => useMinWidth(768));
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked)).toEqual(new Set(["(min-width: 768px)"]));
  });

  it.each([true, false])(
    "the very first render already reads matches (%s), with no pass through the other value",
    (matches) => {
      if (matches) {
        matching.add("(min-width: 1024px)");
      }
      const seen: boolean[] = [];
      renderHook(() => {
        const value = useMinWidth(1024);
        seen.push(value);
        return value;
      });
      expect(seen[0]).toBe(matches);
      expect(new Set(seen)).toEqual(new Set([matches]));
    }
  );

  it("follows the change event of the query", () => {
    const { result } = renderHook(() => useMinWidth(640));
    expect(result.current).toBe(false);
    fire("(min-width: 640px)", true);
    expect(result.current).toBe(true);
    fire("(min-width: 640px)", false);
    expect(result.current).toBe(false);
  });

  it("leaving the screen removes the listener it added", () => {
    const { unmount } = renderHook(() => useMinWidth(640));
    const query = queryOf("(min-width: 640px)");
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

  it("changing the width subscribes again to the new query and lets go of the old one", () => {
    matching.add("(min-width: 900px)");
    const { result, rerender } = renderHook(({ width }) => useMinWidth(width), {
      initialProps: { width: 500 },
    });
    const old = queryOf("(min-width: 500px)");
    expect(result.current).toBe(false);
    expect(old.listeners.size).toBe(1);

    rerender({ width: 900 });
    const next = queryOf("(min-width: 900px)");
    expect(result.current).toBe(true);
    expect(old.listeners.size).toBe(0);
    expect(next.listeners.size).toBe(1);

    fire("(min-width: 900px)", false);
    expect(result.current).toBe(false);
  });

  it("without matchMedia it is false and subscribes to nothing", () => {
    setMatchMedia(undefined);
    const { result, unmount } = renderHook(() => useMinWidth(640));
    expect(result.current).toBe(false);
    expect(() => unmount()).not.toThrow();
    expect(queries.size).toBe(0);
  });

  it("a render to a string gives the narrow page even when the window matches", () => {
    matching.add("(min-width: 640px)");
    function Probe() {
      return <span>{String(useMinWidth(640))}</span>;
    }
    expect(renderToString(<Probe />)).toContain("false");
  });

  it("with no window at all the client snapshot is false and asks for nothing", () => {
    matching.add("(min-width: 640px)");
    vi.stubGlobal("window", undefined);
    function Probe() {
      return <span>{String(useMinWidth(640))}</span>;
    }
    renderToString(<Probe />);
    vi.unstubAllGlobals();

    expect(clientSnapshots).toEqual([false]);
    expect(asked).toEqual([]);
  });
});
