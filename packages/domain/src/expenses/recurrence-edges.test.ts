import { describe, expect, it } from "vitest";
import { dueOccurrences, MAX_OCCURRENCES_PER_PASS } from "./recurrence";

/**
 * How many occurrences of a rule one pass generates: the limit it is given when that is lower than the cap of a pass,
 * and the cap when it asks for more. The dates are written by hand.
 */
const RULE = {
  endsOn: null,
  frequency: "weekly",
  generatedCount: 0,
  startsOn: "2000-01-03",
  today: "2026-12-31",
} as const;

describe("how many occurrences of a rule one pass generates", () => {
  it("stops at the limit it is given when that is below the cap", () => {
    expect(dueOccurrences({ ...RULE, limit: 2 })).toEqual([
      { date: "2000-01-03", index: 0 },
      { date: "2000-01-10", index: 1 },
    ]);
  });

  it("stops at the cap of a pass when it is asked for more", () => {
    const due = dueOccurrences({
      ...RULE,
      limit: MAX_OCCURRENCES_PER_PASS * 2,
    });

    expect(due).toHaveLength(MAX_OCCURRENCES_PER_PASS);
    expect(due.at(-1)?.index).toBe(MAX_OCCURRENCES_PER_PASS - 1);
  });
});
