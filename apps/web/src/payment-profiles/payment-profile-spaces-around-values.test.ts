import { describe, expect, it } from "vitest";
import {
  blankRule,
  draftProblems,
  type FeeDraft,
  type ProfileDraft,
  type RuleDraft,
  ruleInput,
} from "./payment-profile-draft";

const fee = (changes: Partial<FeeDraft>): FeeDraft => ({
  fixedAmount: "",
  mode: "unknown",
  percentage: "",
  ...changes,
});

function problemsOf(changes: Partial<RuleDraft>) {
  const draft: ProfileDraft = {
    name: "A",
    rules: [{ ...blankRule(), ...changes }],
  };
  return draftProblems(draft);
}

describe("o espaço que o teclado do celular deixa ao redor do que foi digitado", () => {
  it.each([" 3", "3 ", " 3 "])(
    "as parcelas %j do cartão de crédito não são erro",
    (installments) => {
      expect(problemsOf({ installments, method: "credit_card" })).toEqual({});
    }
  );

  it("o prazo só com espaços é prazo em branco, não erro", () => {
    expect(problemsOf({ expectedSettlementDays: "   " })).toEqual({});
  });

  it("manda o valor fixo sem os espaços e com o ponto, na taxa e na antecipação", () => {
    const sent = ruleInput({
      ...blankRule(),
      anticipationFee: fee({ fixedAmount: "0,50 ", mode: "fixed" }),
      processingFee: fee({ fixedAmount: " 0,50 ", mode: "fixed" }),
    });
    expect(sent.processingFee).toEqual({
      fixedAmount: "0.50",
      mode: "fixed",
      percentage: null,
    });
    expect(sent.anticipationFee).toEqual({
      fixedAmount: "0.50",
      mode: "fixed",
      percentage: null,
    });
  });
});
