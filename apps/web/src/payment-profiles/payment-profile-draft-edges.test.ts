import { describe, expect, it } from "vitest";
import {
  blankRule,
  draftProblems,
  FIXED_RULE_TEXT,
  INSTALLMENTS_RULE_TEXT,
  type ProfileDraft,
  type RuleDraft,
  ruleFieldId,
  ruleInput,
} from "./payment-profile-draft";

const typedFee = (mode: RuleDraft["processingFee"]["mode"]) => ({
  fixedAmount: "0,50",
  mode,
  percentage: "2.5",
});

const named = (changes: Partial<RuleDraft>): ProfileDraft => ({
  name: "A",
  rules: [{ ...blankRule(), ...changes }],
});

describe("ruleInput: what each fee mode sends", () => {
  it("sends no percentage in the fixed-only mode, even if one was left typed", () => {
    const sent = ruleInput({
      ...blankRule(),
      anticipationFee: typedFee("fixed"),
      processingFee: typedFee("fixed"),
    });
    for (const fee of [sent.processingFee, sent.anticipationFee]) {
      expect(fee).toEqual({
        fixedAmount: "0.50",
        mode: "fixed",
        percentage: null,
      });
    }
  });

  it("sends no fixed amount in the percentage-only mode, even if one was left typed", () => {
    const sent = ruleInput({
      ...blankRule(),
      anticipationFee: typedFee("percentage"),
      processingFee: typedFee("percentage"),
    });
    for (const fee of [sent.processingFee, sent.anticipationFee]) {
      expect(fee).toEqual({
        fixedAmount: null,
        mode: "percentage",
        percentage: "2.5",
      });
    }
  });

  it("sends both in the fixed-and-percentage mode", () => {
    const sent = ruleInput({
      ...blankRule(),
      anticipationFee: typedFee("fixed_and_percentage"),
      processingFee: typedFee("fixed_and_percentage"),
    });
    for (const fee of [sent.processingFee, sent.anticipationFee]) {
      expect(fee).toEqual({
        fixedAmount: "0.50",
        mode: "fixed_and_percentage",
        percentage: "2.5",
      });
    }
  });
});

describe("draftProblems: edges of the credit card installments", () => {
  const installmentsProblem = (installments: string) =>
    draftProblems(named({ installments, method: "credit_card" }));

  it("accepts the largest integer and 1", () => {
    expect(installmentsProblem("2147483647")).toEqual({});
    expect(installmentsProblem("1")).toEqual({});
  });

  it("refuses one past the largest integer and 0", () => {
    const rule = blankRule();
    for (const installments of ["2147483648", "0"]) {
      expect(
        draftProblems({
          name: "A",
          rules: [{ ...rule, installments, method: "credit_card" }],
        })
      ).toEqual({
        [ruleFieldId(rule, "installments")]: INSTALLMENTS_RULE_TEXT,
      });
    }
  });
});

describe("draftProblems: edges of the fixed fee", () => {
  const fixedProblems = (fixedAmount: string) =>
    draftProblems(
      named({ processingFee: { fixedAmount, mode: "fixed", percentage: "" } })
    );

  it("accepts a zero fixed fee, with or without decimals", () => {
    expect(fixedProblems("0")).toEqual({});
    expect(fixedProblems("0,00")).toEqual({});
  });

  it("refuses a negative or empty fixed fee", () => {
    for (const fixedAmount of ["-0,5", ""]) {
      const rule = blankRule();
      expect(
        draftProblems({
          name: "A",
          rules: [
            {
              ...rule,
              processingFee: { fixedAmount, mode: "fixed", percentage: "" },
            },
          ],
        })
      ).toEqual({ [ruleFieldId(rule, "processing-fixed")]: FIXED_RULE_TEXT });
    }
  });
});
