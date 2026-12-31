import type { Transition } from "motion/react";
import { describe, expect, it } from "vitest";
import { transitionWithDelay } from "./motion-utils";

const ASKED: Transition = { duration: 1.6, ease: "linear", type: "tween" };

describe("the transition with a delay", () => {
  it("is the one asked for, starting after the delay, and not the default of the charts", () => {
    expect(transitionWithDelay(ASKED, 0.3)).toEqual({
      delay: 0.3,
      duration: 1.6,
      ease: "linear",
      type: "tween",
    });
  });
});
