import { describe, expect, it } from "vitest";
import { periodResult } from "../economics/sale-economics";
import {
  evaluateGoal,
  hasUnstorableCharacter,
  InvalidGoalError,
  MAX_SALE_COUNT_TARGET,
  normalizeGoal,
  normalizeGoalTarget,
} from "./goal";

describe("the text a goal cannot store, at the edges of the surrogates", () => {
  it.each([
    ["the last high surrogate, alone", "\uDBFF"],
    ["the first low surrogate, alone", "\uDC00"],
    ["the last low surrogate, alone", "\uDFFF"],
    ["a high surrogate before a character that is not a low one", "\uD800a"],
  ])("refuses %s", (_, text) => {
    expect(hasUnstorableCharacter(text)).toBe(true);
  });

  it.each([
    ["the first pair (U+10000)", "\uD800\uDC00"],
    ["the last pair (U+10FFFF)", "\uDBFF\uDFFF"],
    ["a pair that ends on the last low surrogate", "\uD800\uDFFF"],
    ["the character just before the surrogates", "\uD7FF"],
    ["the character just after the surrogates", "\uE000"],
  ])("takes %s", (_, text) => {
    expect(hasUnstorableCharacter(text)).toBe(false);
  });
});

describe("the target of a goal by count of sales, at the edges", () => {
  it("takes 1 and exactly the maximum, and refuses 0 and one more than the maximum", () => {
    expect(MAX_SALE_COUNT_TARGET).toBe(1_000_000);
    expect(normalizeGoalTarget("sale_count", "1")).toBe("1");
    expect(normalizeGoalTarget("sale_count", "1000000")).toBe("1000000");
    expect(() => normalizeGoalTarget("sale_count", "0")).toThrow(
      InvalidGoalError
    );
    expect(() => normalizeGoalTarget("sale_count", "1000001")).toThrow(
      InvalidGoalError
    );
  });
});

describe("the period of a goal, at the edges", () => {
  const today = "2026-10-14";
  const goal = (startsOn: string, endsOn: string) =>
    normalizeGoal(
      { endsOn, kind: "sale_count", startsOn, target: "10" },
      today
    );

  it("takes a start on 2000-01-01, and refuses one the day before", () => {
    expect(goal("2000-01-01", "2000-01-31").startsOn).toBe("2000-01-01");
    expect(() => goal("1999-12-31", "2000-01-31")).toThrow(InvalidGoalError);
  });

  it("takes a start exactly 366 days after today, and refuses 367", () => {
    expect(goal("2027-10-15", "2027-10-31").startsOn).toBe("2027-10-15");
    expect(() => goal("2027-10-16", "2027-10-31")).toThrow(InvalidGoalError);
  });

  it("takes a period of exactly 366 days, and refuses one of 367", () => {
    expect(goal("2026-10-14", "2027-10-14").endsOn).toBe("2027-10-14");
    expect(() => goal("2026-10-14", "2027-10-15")).toThrow(InvalidGoalError);
  });

  it("takes a name of exactly 100 characters, and refuses one of 101", () => {
    const named = (name: string) =>
      normalizeGoal(
        {
          endsOn: "2026-10-31",
          kind: "sale_count",
          name,
          startsOn: "2026-10-14",
          target: "10",
        },
        today
      );
    expect(named("n".repeat(100)).name).toHaveLength(100);
    expect(() => named("n".repeat(101))).toThrow(InvalidGoalError);
  });

  it("takes a goal of a single day, and refuses one that ends before it starts", () => {
    expect(goal("2026-10-14", "2026-10-14").endsOn).toBe("2026-10-14");
    expect(() => goal("2026-10-14", "2026-10-13")).toThrow(InvalidGoalError);
  });
});

describe("the evaluation of a goal with nothing sold", () => {
  it("does not call a period that ends today ended", () => {
    expect(
      evaluateGoal(
        { endsOn: "2026-10-14", kind: "sale_count", target: "10" },
        periodResult([], []),
        "2026-10-14"
      ).periodEnded
    ).toBe(false);
  });

  it("has no percent, and has not reached the target", () => {
    expect(
      evaluateGoal(
        { endsOn: "2026-10-31", kind: "sale_count", target: "10" },
        periodResult([], []),
        "2026-10-14"
      )
    ).toEqual({
      percent: null,
      periodEnded: false,
      progress: "0",
      reached: false,
    });
  });
});
