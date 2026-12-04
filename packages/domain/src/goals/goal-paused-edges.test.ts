import { describe, expect, it } from "vitest";
import { pausedGoalIds } from "./goal";

const today = "2026-10-14";

const goal = (
  id: string,
  day: number,
  options: { endsOn?: string; startsOn?: string } = {}
) => ({
  createdAt: new Date(Date.UTC(2026, 9, day)),
  endsOn: options.endsOn ?? "2026-10-31",
  id,
  startsOn: options.startsOn ?? "2026-10-01",
});

describe("the goals a plan pauses, at the edges of the day", () => {
  it("still gives a place to a goal whose period ends today", () => {
    const endsToday = goal("today", 1, { endsOn: today });
    expect(pausedGoalIds([endsToday], 0, today)).toEqual(["today"]);
    expect(pausedGoalIds([endsToday, goal("other", 2)], 1, today)).toEqual([
      "other",
    ]);
  });

  it("counts a goal that starts today as started, ahead of one that starts tomorrow", () => {
    const startsToday = goal("starts-today", 3, { startsOn: today });
    const startsTomorrow = goal("starts-tomorrow", 1, {
      startsOn: "2026-10-15",
    });
    expect(pausedGoalIds([startsToday, startsTomorrow], 1, today)).toEqual([
      "starts-tomorrow",
    ]);
    expect(pausedGoalIds([startsTomorrow, startsToday], 1, today)).toEqual([
      "starts-tomorrow",
    ]);
  });
});
