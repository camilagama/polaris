import { describe, expect, it } from "vitest";
import {
  newRuleDraft,
  type RuleDraft,
  validateRuleDraft,
} from "./expense-rule-model";

/**
 * A payee of the longest size with spaces around it is measured without them. The draft is written by hand.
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
