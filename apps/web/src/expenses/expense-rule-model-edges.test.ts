import { describe, expect, it } from "vitest";
import {
  isRuleFrequency,
  newRuleDraft,
  type RuleDraft,
  validateRuleDraft,
} from "./expense-rule-model";

/**
 * Edges of the form of a recurring expense: the three words of the frequency and nothing else, the first day a rule may
 * start, and a payee of the longest size with spaces around it, which is measured without them. The drafts are written
 * by hand.
 */
const TODAY = "2026-10-14";
const CATEGORY = "0199c2d0-0000-7000-8000-000000000001";

function draft(overrides: Partial<RuleDraft> = {}): RuleDraft {
  return {
    ...newRuleDraft(TODAY),
    amount: "1.500,50",
    categoryId: CATEGORY,
    description: "Aluguel",
    ...overrides,
  };
}

describe("which words are a frequency of a rule", () => {
  it("takes the three of the form and nothing else", () => {
    expect(isRuleFrequency("weekly")).toBe(true);
    expect(isRuleFrequency("monthly")).toBe(true);
    expect(isRuleFrequency("yearly")).toBe(true);
    expect(isRuleFrequency("daily")).toBe(false);
    expect(isRuleFrequency("")).toBe(false);
  });
});

describe("the first day a new rule may start", () => {
  it("is 2000-01-01, and the day before is refused", () => {
    const options = { fixedStart: false, today: TODAY };

    expect(
      validateRuleDraft(draft({ startsOn: "2000-01-01" }), options).errors
        .startsOn
    ).toBeUndefined();
    expect(
      validateRuleDraft(draft({ startsOn: "1999-12-31" }), options).errors
        .startsOn
    ).toBe("A data de início não pode ser anterior a 2000.");
  });
});

describe("a payee of the longest size with spaces around it", () => {
  it("is measured without the spaces", () => {
    const payee = "a".repeat(120);

    const result = validateRuleDraft(draft({ payee: `  ${payee}  ` }), {
      fixedStart: false,
      today: TODAY,
    });

    expect(result.errors.payee).toBeUndefined();
    expect(result.input?.payee).toBe(payee);
  });
});
