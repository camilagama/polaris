import { describe, expect, it } from "vitest";
import { goalExpectedValue } from "./goal-pace";

const countGoal = (target: string) => ({
  kind: "sale_count" as const,
  target,
});

describe("goalExpectedValue of a sale-count goal", () => {
  it.each([
    // the share of the target is rounded half up to a whole number of sales
    ["25", 50, "13"],
    ["25", 30, "8"],
    ["3", 50, "2"],
    ["1", 50, "1"],
    ["7", 33, "2"],
    ["7", 36, "3"],
  ])(
    "target %s at %i percent reads %s sales",
    (target, expectedPercent, text) => {
      expect(goalExpectedValue(countGoal(target), { expectedPercent })).toBe(
        text
      );
    }
  );

  it("is the whole target when the whole period is over", () => {
    expect(goalExpectedValue(countGoal("200"), { expectedPercent: 100 })).toBe(
      "200"
    );
    expect(goalExpectedValue(countGoal("1000"), { expectedPercent: 100 })).toBe(
      "1000"
    );
  });
});
