// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { followMotionLevel, useMotionLevel } from "./motion-level";

function stubWindowMedia(state: {
  coarse: boolean;
  height: number;
  reduced: boolean;
  width: number;
}) {
  const listeners = new Set<() => void>();
  vi.stubGlobal("innerWidth", state.width);
  vi.stubGlobal("innerHeight", state.height);
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: (_type: string, listener: () => void) => {
      listeners.add(listener);
    },
    matches:
      (query === "(pointer: coarse)" && state.coarse) ||
      (query === "(prefers-reduced-motion: reduce)" && state.reduced),
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  }));
  return {
    fire: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
    listeners,
  };
}

describe("motion level in the page", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.motion;
    delete document.body.dataset.motion;
  });

  it("writes the level on <html> when no root is given", () => {
    stubWindowMedia({ coarse: true, height: 740, reduced: false, width: 360 });

    const stop = followMotionLevel();

    expect(document.documentElement.dataset.motion).toBe("essential");
    expect(document.body.dataset.motion).toBeUndefined();
    stop();
  });

  it("gives a component the level of the window and follows it while it is mounted", () => {
    const state = { coarse: true, height: 740, reduced: false, width: 360 };
    const media = stubWindowMedia(state);

    const { result, unmount } = renderHook(() => useMotionLevel());
    expect(result.current).toBe("essential");
    expect(media.listeners.size).toBeGreaterThan(0);

    state.coarse = false;
    act(() => {
      media.fire();
    });
    expect(result.current).toBe("full");

    unmount();
    expect(media.listeners.size).toBe(0);
  });

  it("gives a component the level of the window when it mounts", () => {
    stubWindowMedia({
      coarse: false,
      height: 800,
      reduced: false,
      width: 1280,
    });

    const { result } = renderHook(() => useMotionLevel());

    expect(result.current).toBe("full");
  });

  it("renders to a string with the safe level, whatever the window would say", () => {
    stubWindowMedia({
      coarse: false,
      height: 800,
      reduced: false,
      width: 1280,
    });
    function Level() {
      return <p>{useMotionLevel()}</p>;
    }

    expect(renderToString(<Level />)).toContain("essential");
  });
});
