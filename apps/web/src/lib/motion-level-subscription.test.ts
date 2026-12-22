import { afterEach, describe, expect, it, vi } from "vitest";
import { followMotionLevel, readMotionLevel } from "./motion-level";

interface Call {
  listener: () => void;
  query: string;
  type: string;
}

function stubWindow(
  state: { coarse?: boolean; height: number; width: number },
  { withMatchMedia = true }: { withMatchMedia?: boolean } = {}
) {
  const added: Call[] = [];
  const removed: Call[] = [];
  vi.stubGlobal("window", {
    innerHeight: state.height,
    innerWidth: state.width,
    ...(withMatchMedia
      ? {
          matchMedia: (query: string) => ({
            addEventListener: (type: string, listener: () => void) => {
              added.push({ listener, query, type });
            },
            matches: query === "(pointer: coarse)" && state.coarse === true,
            removeEventListener: (type: string, listener: () => void) => {
              removed.push({ listener, query, type });
            },
          }),
        }
      : {}),
  });
  return { added, removed };
}

describe("motion level: what the window is asked and heard on", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("listens to the preference, the pointer and the two lines of size, as a change, and lets go of the same ones", () => {
    const { added, removed } = stubWindow({ height: 800, width: 1280 });
    const root = { dataset: {} as Record<string, string> };

    const stop = followMotionLevel(root as unknown as HTMLElement);

    expect(added.map(({ query, type }) => [query, type])).toEqual([
      ["(prefers-reduced-motion: reduce)", "change"],
      ["(pointer: coarse)", "change"],
      ["(max-width: 759.98px), (max-height: 500px)", "change"],
    ]);
    expect(removed).toEqual([]);

    stop();

    expect(removed.map(({ query, type }) => [query, type])).toEqual([
      ["(prefers-reduced-motion: reduce)", "change"],
      ["(pointer: coarse)", "change"],
      ["(max-width: 759.98px), (max-height: 500px)", "change"],
    ]);
    for (const [index, call] of removed.entries()) {
      expect(call.listener).toBe(added[index]?.listener);
    }
  });

  it("reads the height of the window as the height and the width as the width", () => {
    stubWindow({ coarse: true, height: 400, width: 1000 });
    expect(readMotionLevel()).toBe("essential");

    stubWindow({ coarse: true, height: 1000, width: 400 });
    expect(readMotionLevel()).toBe("essential");

    stubWindow({ coarse: true, height: 1000, width: 1000 });
    expect(readMotionLevel()).toBe("full");

    stubWindow({ coarse: true, height: 600, width: 1000 });
    expect(readMotionLevel()).toBe("full");

    stubWindow({ coarse: true, height: 1000, width: 600 });
    expect(readMotionLevel()).toBe("essential");
  });

  it("with no window, it writes the safe level and stops without error", () => {
    vi.stubGlobal("window", undefined);
    const root = { dataset: {} as Record<string, string> };

    const stop = followMotionLevel(root as unknown as HTMLElement);

    expect(root.dataset.motion).toBe("essential");
    expect(() => stop()).not.toThrow();
  });

  it("with a window that cannot match media, it writes the safe level and stops without error", () => {
    const { added } = stubWindow(
      { height: 800, width: 1280 },
      { withMatchMedia: false }
    );
    const root = { dataset: {} as Record<string, string> };

    const stop = followMotionLevel(root as unknown as HTMLElement);

    expect(root.dataset.motion).toBe("essential");
    expect(added).toEqual([]);
    expect(() => stop()).not.toThrow();
  });
});
