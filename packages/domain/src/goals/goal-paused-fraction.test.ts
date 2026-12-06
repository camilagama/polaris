import { describe, expect, it } from "vitest";
import { pausedGoalIds } from "./goal";

/**
 * Which goals the plan pauses when its limit is not a whole number: the limit is cut down to the whole number below
 * it, so a plan that allows 1.5 goals keeps one. The goals are written by hand.
 */
const goal = (id: string, day: number) => ({
  createdAt: new Date(Date.UTC(2026, 9, day)),
  endsOn: "2026-12-31",
  id,
  startsOn: "2026-10-01",
});

describe("the goals paused by a limit that is not a whole number", () => {
  it("keeps as many as the whole number below the limit", () => {
    const active = [goal("a", 1), goal("b", 2), goal("c", 3)];

    expect(pausedGoalIds(active, 1.5, "2026-10-14")).toEqual(["b", "c"]);
  });
});
