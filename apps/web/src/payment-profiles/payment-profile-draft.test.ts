import type { PaymentProfileReadModel } from "@polaris/contracts";
import { MAX_EXPECTED_SETTLEMENT_DAYS } from "@polaris/domain/sales/payment-profile";
import { describe, expect, it } from "vitest";
import {
  blankDraft,
  blankFee,
  blankRule,
  decimalInputValue,
  draftProblems,
  FIXED_RULE_TEXT,
  hasRepeatedRules,
  INSTALLMENTS_RULE_TEXT,
  NAME_ID,
  NAME_REQUIRED,
  type ProfileDraft,
  profileDraft,
  profileDraftKey,
  type RuleDraft,
  ruleFieldId,
  ruleInput,
  SETTLEMENT_MAX_TEXT,
  SETTLEMENT_RULE_TEXT,
} from "./payment-profile-draft";

const named = (name: string, ...rules: Partial<RuleDraft>[]): ProfileDraft => ({
  name,
  rules: rules.map((changes) => ({ ...blankRule(), ...changes })),
});

describe("draftProblems", () => {
  it("accepts a named profile with a Pix rule and unknown fees", () => {
    expect(draftProblems(named("Maquininha", {}))).toEqual({});
  });

  it("asks for the name, even when it is only spaces", () => {
    expect(draftProblems(named("   ", {}))).toEqual({
      [NAME_ID]: NAME_REQUIRED,
    });
  });

  it("asks for whole installments, from 1, only for the credit card", () => {
    const rule = blankRule();
    for (const text of ["", "0", "1,5", "-2", "abc", "2147483648"]) {
      expect(
        draftProblems(
          named("A", { ...rule, installments: text, method: "credit_card" })
        )
      ).toEqual({
        [ruleFieldId(rule, "installments")]: INSTALLMENTS_RULE_TEXT,
      });
    }
    expect(
      draftProblems(named("A", { installments: "12", method: "credit_card" }))
    ).toEqual({});
    // a Pix rule does not use the installments: what is left in the field is not a problem
    expect(
      draftProblems(named("A", { installments: "0", method: "pix" }))
    ).toEqual({});
  });

  it("accepts the settlement empty or in whole days, 0 included", () => {
    const rule = blankRule();
    for (const text of ["", "0", "30"]) {
      expect(
        draftProblems(named("A", { ...rule, expectedSettlementDays: text }))
      ).toEqual({});
    }
    for (const text of ["1,5", "-1", "x"]) {
      expect(
        draftProblems(named("A", { ...rule, expectedSettlementDays: text }))
      ).toEqual({ [ruleFieldId(rule, "settlement")]: SETTLEMENT_RULE_TEXT });
    }
  });

  it("stops the settlement at the domain limit, on the field of the rule that passed it", () => {
    const first = blankRule();
    const second = { ...blankRule(), method: "cash" as const };
    const days = (text: string, other = "30") =>
      draftProblems(
        named(
          "A",
          { ...first, expectedSettlementDays: other },
          { ...second, expectedSettlementDays: text }
        )
      );
    expect(SETTLEMENT_MAX_TEXT).toBe("O prazo não pode passar de 3.650 dias.");
    expect(days(String(MAX_EXPECTED_SETTLEMENT_DAYS))).toEqual({});
    for (const over of [
      String(MAX_EXPECTED_SETTLEMENT_DAYS + 1),
      "2147483647",
      "2147483648",
      "99999999999999999999",
      "0003651",
    ]) {
      expect(days(over)).toEqual({
        [ruleFieldId(second, "settlement")]: SETTLEMENT_MAX_TEXT,
      });
    }
    expect(days("30", "3651")).toEqual({
      [ruleFieldId(first, "settlement")]: SETTLEMENT_MAX_TEXT,
    });
    for (const text of ["-1", "1,5", "abc", "1e5", "Infinity", "0x1000"]) {
      expect(days(text)).toEqual({
        [ruleFieldId(second, "settlement")]: SETTLEMENT_RULE_TEXT,
      });
    }
    expect(days("")).toEqual({});
    expect(days("0")).toEqual({});
  });

  it("sends the settlement at the limit unchanged", () => {
    expect(
      ruleInput({
        ...blankRule(),
        expectedSettlementDays: String(MAX_EXPECTED_SETTLEMENT_DAYS),
      }).expectedSettlementDays
    ).toBe(MAX_EXPECTED_SETTLEMENT_DAYS);
  });

  it("asks for the fixed amount only when the fee has one, and for a number that is not negative", () => {
    const rule = blankRule();
    const fixed = (fixedAmount: string) => ({
      ...rule,
      processingFee: { ...blankFee(), fixedAmount, mode: "fixed" as const },
    });
    for (const text of ["", "  ", "x", "-0.5"]) {
      expect(draftProblems(named("A", fixed(text)))).toEqual({
        [ruleFieldId(rule, "processing-fixed")]: FIXED_RULE_TEXT,
      });
    }
    expect(draftProblems(named("A", fixed("0.50")))).toEqual({});
    // a fee that does not use the fixed amount does not look at what is left in it
    expect(
      draftProblems(
        named("A", {
          ...rule,
          anticipationFee: { ...blankFee(), fixedAmount: "x", mode: "none" },
        })
      )
    ).toEqual({});
  });

  it("limits the percentage to 0 to 100 and names it, in the order of the form", () => {
    const first = blankRule();
    const second = blankRule();
    const percentage = (text: string) => ({
      ...blankFee(),
      mode: "percentage" as const,
      percentage: text,
    });
    const problems = draftProblems(
      named(
        "",
        { ...first, processingFee: percentage("150") },
        { ...second, anticipationFee: percentage("") }
      )
    );
    expect(Object.keys(problems)).toEqual([
      NAME_ID,
      ruleFieldId(first, "processing-percentage"),
      ruleFieldId(second, "anticipation-percentage"),
    ]);
    expect(problems[ruleFieldId(first, "processing-percentage")]).toBe(
      "Informe um percentual de 0 a 100, por exemplo 2,5."
    );
  });
});

describe("ruleInput", () => {
  it("sends installments and plan only for the credit card, and the fees by their mode", () => {
    const pix = ruleInput({
      ...blankRule(),
      installments: "9",
      method: "pix",
      processingFee: {
        fixedAmount: "1.00",
        mode: "percentage",
        percentage: " 2.5 ",
      },
    });
    expect(pix).toMatchObject({
      installmentPlan: null,
      installments: null,
      processingFee: {
        fixedAmount: null,
        mode: "percentage",
        percentage: "2.5",
      },
    });
    const credit = ruleInput({
      ...blankRule(),
      expectedSettlementDays: "30",
      installmentPlan: "issuer",
      installments: "3",
      method: "credit_card",
    });
    expect(credit).toMatchObject({
      expectedSettlementDays: 30,
      installmentPlan: "issuer",
      installments: 3,
    });
  });
});

describe("ruleInput, settlement", () => {
  it("sends no settlement for an empty or blank field, and the days otherwise", () => {
    for (const text of ["", "  "]) {
      expect(
        ruleInput({ ...blankRule(), expectedSettlementDays: text })
          .expectedSettlementDays
      ).toBeNull();
    }
    expect(
      ruleInput({ ...blankRule(), expectedSettlementDays: " 0 " })
        .expectedSettlementDays
    ).toBe(0);
  });
});

describe("the fixed amount of a fee", () => {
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
        id: "rule-1",
        installmentPlan: null,
        installments: null,
        method: "pix",
        processingFee: {
          fixedAmount: "0.50",
          mode: "fixed",
          percentage: null,
        },
      },
    ],
    status: "active",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
  };

  it("fills the field with the comma when a saved profile is edited, and sends the point back", () => {
    const draft = profileDraft(saved);
    const [rule] = draft.rules;
    expect(rule?.processingFee.fixedAmount).toBe("0,50");
    expect(rule && ruleInput(rule).processingFee.fixedAmount).toBe("0.50");
  });

  it("accepts what the person types with the comma, and sends it with the point", () => {
    const rule = blankRule();
    const typed = {
      ...rule,
      processingFee: {
        ...blankFee(),
        fixedAmount: "1,5",
        mode: "fixed" as const,
      },
    };
    expect(draftProblems(named("A", typed))).toEqual({});
    expect(ruleInput(typed).processingFee.fixedAmount).toBe("1.5");
  });

  it("does not take the thousands separator as the comma", () => {
    const rule = blankRule();
    const typed = {
      ...rule,
      processingFee: {
        ...blankFee(),
        fixedAmount: "1.500,50",
        mode: "fixed" as const,
      },
    };
    expect(draftProblems(named("A", typed))).toEqual({
      [ruleFieldId(rule, "processing-fixed")]: FIXED_RULE_TEXT,
    });
  });

  it("does not count an unedited profile as changed, and counts the fixed amount typed again with another value", () => {
    // the screen warns about unsent work by comparing the draft with the one the edit started from
    const base = profileDraftKey(profileDraft(saved));
    const typed = (fixedAmount: string) => {
      const draft = profileDraft(saved);
      const [rule] = draft.rules;
      if (rule) {
        rule.processingFee = { ...rule.processingFee, fixedAmount };
      }
      return profileDraftKey(draft);
    };
    // the same value typed by the person, with the comma, is what the field already showed
    expect(typed("0,50")).toBe(base);
    expect(typed("0,5")).toBe(base);
    expect(typed("0,6")).not.toBe(base);
  });
});

describe("hasRepeatedRules", () => {
  it("is true for the same method, and for the same installments and plan of the credit card", () => {
    expect(hasRepeatedRules(named("A", {}, {}).rules)).toBe(true);
    expect(
      hasRepeatedRules(
        named(
          "A",
          { installments: "3", method: "credit_card" },
          { installments: "03", method: "credit_card" }
        ).rules
      )
    ).toBe(true);
  });

  it("is false for another method, installments or plan", () => {
    expect(
      hasRepeatedRules(named("A", { method: "pix" }, { method: "cash" }).rules)
    ).toBe(false);
    expect(
      hasRepeatedRules(
        named(
          "A",
          { installments: "1", method: "credit_card" },
          { installments: "2", method: "credit_card" },
          {
            installmentPlan: "issuer",
            installments: "1",
            method: "credit_card",
          }
        ).rules
      )
    ).toBe(false);
  });
});

describe("the percentage of a fee", () => {
  const savedWith = (percentage: string): PaymentProfileReadModel => ({
    archivedAt: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    id: "0199c2d0-0000-7000-8000-0000000000c2",
    name: "Maquininha",
    organizationId: "0199c2d0-0000-7000-8000-00000000a001",
    rules: [
      {
        anticipationFee: { fixedAmount: null, mode: "none", percentage: null },
        expectedSettlementDays: 1,
        id: "rule-1",
        installmentPlan: null,
        installments: null,
        method: "pix",
        processingFee: { fixedAmount: null, mode: "percentage", percentage },
      },
    ],
    status: "active",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
  });
  const typing = (text: string) => ({
    ...blankRule(),
    processingFee: {
      ...blankFee(),
      mode: "percentage" as const,
      percentage: text,
    },
  });

  it("fills the field with the comma when a saved profile is edited, and saving it untouched sends the same rate", () => {
    for (const [stored, shown] of [
      ["12.500000", "12,5"],
      ["2.990000", "2,99"],
      ["3.000000", "3"],
      ["0.000001", "0,000001"],
    ] as const) {
      const [rule] = profileDraft(savedWith(stored)).rules;
      expect(rule?.processingFee.percentage).toBe(shown);
      expect(rule && Number(ruleInput(rule).processingFee.percentage)).toBe(
        Number(stored)
      );
    }
  });

  it("keeps the comma in the field and sends the point", () => {
    const typed = typing("2,5");
    expect(draftProblems(named("A", typed))).toEqual({});
    expect(ruleInput(typed).processingFee.percentage).toBe("2.5");
  });

  it("still accepts the point, and sends it as typed", () => {
    const typed = typing("2.5");
    expect(draftProblems(named("A", typed))).toEqual({});
    expect(ruleInput(typed).processingFee.percentage).toBe("2.5");
  });

  it("refuses a comma with nothing on one side or more than one", () => {
    for (const text of ["2,", ",5", "2,5,3", "2, 5"]) {
      expect(Object.values(draftProblems(named("A", typing(text))))).toEqual([
        "Informe um percentual de 0 a 100, por exemplo 2,5.",
      ]);
    }
  });

  it("does not take the thousands separator as the comma", () => {
    const typed = typing("1.000,5");
    expect(Object.values(draftProblems(named("A", typed)))).toEqual([
      "Informe um percentual de 0 a 100, por exemplo 2,5.",
    ]);
  });
});

describe("profileDraftKey and decimalInputValue", () => {
  it("ignores the ids the form makes up, so a copy of the same draft is not a change", () => {
    const draft = blankDraft();
    const copy = {
      ...draft,
      rules: draft.rules.map((rule) => ({ ...rule, draftId: "other" })),
    };
    expect(profileDraftKey(copy)).toBe(profileDraftKey(draft));
    expect(profileDraftKey({ ...draft, name: "x" })).not.toBe(
      profileDraftKey(draft)
    );
  });

  it("reads a rate typed with a comma and the same rate typed with a point as one value", () => {
    const withFee = (
      field: "fixedAmount" | "percentage",
      value: string,
      slot: "processingFee" | "anticipationFee" = "processingFee"
    ) =>
      named("Maquininha", {
        [slot]: { ...blankFee(), mode: "fixed_and_percentage", [field]: value },
      });
    for (const slot of ["processingFee", "anticipationFee"] as const) {
      expect(profileDraftKey(withFee("percentage", "2,5", slot))).toBe(
        profileDraftKey(withFee("percentage", "2.5", slot))
      );
      expect(profileDraftKey(withFee("percentage", "2,5", slot))).not.toBe(
        profileDraftKey(withFee("percentage", "2,6", slot))
      );
      expect(profileDraftKey(withFee("fixedAmount", "10,00", slot))).toBe(
        profileDraftKey(withFee("fixedAmount", "10.00", slot))
      );
      expect(profileDraftKey(withFee("fixedAmount", "10,00", slot))).not.toBe(
        profileDraftKey(withFee("fixedAmount", "10,01", slot))
      );
    }
  });

  it("ignores spaces around a rate and keeps a text with both separators apart from the plain number", () => {
    const withPercentage = (value: string) =>
      named("Maquininha", {
        processingFee: {
          ...blankFee(),
          mode: "percentage",
          percentage: value,
        },
      });
    expect(profileDraftKey(withPercentage(" 2,5 "))).toBe(
      profileDraftKey(withPercentage("2.5"))
    );
    expect(profileDraftKey(withPercentage("1.000,50"))).not.toBe(
      profileDraftKey(withPercentage("1000.50"))
    );
  });

  it("reads a rate by its value, so trailing zeros are not a change and a different value or invalid text is", () => {
    const withRate = (
      value: string,
      slot: "processingFee" | "anticipationFee" = "processingFee"
    ) =>
      named("Maquininha", {
        [slot]: {
          ...blankFee(),
          fixedAmount: value,
          mode: "fixed_and_percentage",
          percentage: value,
        },
      });
    for (const slot of ["processingFee", "anticipationFee"] as const) {
      const same = (a: string, b: string) =>
        expect(profileDraftKey(withRate(a, slot))).toBe(
          profileDraftKey(withRate(b, slot))
        );
      const different = (a: string, b: string) =>
        expect(profileDraftKey(withRate(a, slot))).not.toBe(
          profileDraftKey(withRate(b, slot))
        );
      same("2,50", "2,5");
      same("2.5", "2,5");
      same("10", "10,00");
      same("0,50", "0,5");
      same("02,5", "2,5");
      different("2,5", "2,6");
      different("10", "100");
      different("0,10", "0,01");
      different("2,5", "2,5x");
      different("abc", "2,5");
      different("", "0");
      different("0,1000000000000000000001", "0,1");
    }
  });

  it("turns the comma of the keyboard into the point, unless the text has both", () => {
    expect(decimalInputValue("2,5")).toBe("2.5");
    expect(decimalInputValue("1.000,50")).toBe("1.000,50");
  });
});
