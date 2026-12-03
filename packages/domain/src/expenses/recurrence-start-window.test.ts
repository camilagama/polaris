import { describe, expect, it } from "vitest";
import { normalizeExpenseRule } from "./recurrence";

describe("normalizeExpenseRule start window", () => {
  it("accepts a start on the first day of the competence window", () => {
    expect(
      normalizeExpenseRule(
        {
          amount: "1500",
          description: "Aluguel",
          frequency: "monthly",
          startsOn: "2000-01-01",
        },
        "2026-10-09"
      ).startsOn
    ).toBe("2000-01-01");
  });
});
