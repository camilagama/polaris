import type { PaymentProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  blankDraft,
  draftProblems,
  FIXED_RULE_TEXT,
  hasRepeatedRules,
  type ProfileDraft,
  profileDraft,
  type RuleDraft,
  ruleFieldId,
  ruleInput,
} from "./payment-profile-draft";

const saved: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: "2026-10-01T12:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-0000000000c1",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [
    {
      anticipationFee: { fixedAmount: null, mode: "none", percentage: null },
      expectedSettlementDays: 1,
      id: "0199c2d0-0000-7000-8000-0000000000d1",
      installmentPlan: null,
      installments: null,
      method: "pix",
      processingFee: {
        fixedAmount: null,
        mode: "percentage",
        percentage: "2.500000",
      },
    },
  ],
  status: "active",
  updatedAt: "2026-10-01T12:00:00.000Z",
  version: 1,
};

function firstRule(draft: ProfileDraft): RuleDraft {
  const [rule] = draft.rules;
  if (!rule) {
    throw new Error("expected a rule");
  }
  return rule;
}

// the form changes only the field the person touched and keeps the rest of the rule
const changed = (rule: RuleDraft, changes: Partial<RuleDraft>): RuleDraft => ({
  ...rule,
  ...changes,
});

describe("a new rule of a payment profile", () => {
  it("opens as Pix", () => {
    expect(firstRule(blankDraft()).method).toBe("pix");
  });

  it("changed to credit card, is already one installment by the store", () => {
    const rule = changed(firstRule(blankDraft()), { method: "credit_card" });
    expect(draftProblems({ name: "Maquininha", rules: [rule] })).toEqual({});
    expect(ruleInput(rule)).toMatchObject({
      installmentPlan: "merchant",
      installments: 1,
    });
  });
});

describe("a saved rule without installments, edited", () => {
  it("changed to credit card, is already one installment by the store", () => {
    const draft = profileDraft(saved);
    const rule = changed(firstRule(draft), { method: "credit_card" });
    expect(draftProblems({ ...draft, rules: [rule] })).toEqual({});
    expect(ruleInput(rule)).toMatchObject({
      installmentPlan: "merchant",
      installments: 1,
    });
  });

  it("given a fixed part it never had, asks for the value instead of bringing zero", () => {
    const draft = profileDraft(saved);
    const original = firstRule(draft);
    const rule = changed(original, {
      processingFee: {
        ...original.processingFee,
        mode: "fixed_and_percentage",
      },
    });
    expect(rule.processingFee.fixedAmount).toBe("");
    expect(draftProblems({ ...draft, rules: [rule] })).toEqual({
      [ruleFieldId(rule, "processing-fixed")]: FIXED_RULE_TEXT,
    });
  });
});

describe("repeated rules after a method change", () => {
  it("a rule that was credit by the issuer and went back to Pix repeats the other Pix rule", () => {
    const pix = firstRule(blankDraft());
    const wasCredit = changed(firstRule(blankDraft()), {
      installmentPlan: "issuer",
      installments: "3",
      method: "pix",
    });
    expect(hasRepeatedRules([pix, wasCredit])).toBe(true);
  });
});
