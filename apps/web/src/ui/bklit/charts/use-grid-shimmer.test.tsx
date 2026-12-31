// @vitest-environment happy-dom
import { MotionConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useGridShimmer } from "./use-grid-shimmer";

/** The background lines of the app's chart, which never asks for the band of light that runs over them. */
function Lines() {
  const { shimmerEnabled } = useGridShimmer({
    active: false,
    innerWidth: 600,
    shimmer: false,
    shimmerLength: 140,
    shimmerSpeed: 1,
    shimmerSync: false,
  });
  return createElement("output", null, shimmerEnabled ? "com brilho" : "parada");
}

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

describe("the grid of a chart that asks for no shimmer", () => {
  it("has no band of light over it where motion is allowed", () => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    mounted.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    act(() => {
      root.render(
        createElement(
          MotionConfig,
          { reducedMotion: "never" },
          createElement(Lines)
        )
      );
    });
    expect(host.querySelector("output")?.textContent).toBe("parada");
  });
});
