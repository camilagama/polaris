import { describe, expect, it } from "vitest";
import {
  newRuleDraft,
  type RuleDraft,
  ruleFrequencyLabel,
  validateRuleDraft,
} from "./expense-rule-model";

const TODAY = "2026-10-14";
const CATEGORY = "0199c2d0-0000-7000-8000-000000000001";

function draft(overrides: Partial<RuleDraft> = {}): RuleDraft {
  return {
    ...newRuleDraft(TODAY),
    amount: "1.500,50",
    categoryId: CATEGORY,
    description: "  Aluguel  ",
    ...overrides,
  };
}

describe("ruleFrequencyLabel", () => {
  it("names each frequency in Portuguese", () => {
    expect(ruleFrequencyLabel("weekly")).toBe("Toda semana");
    expect(ruleFrequencyLabel("monthly")).toBe("Todo mês");
    expect(ruleFrequencyLabel("yearly")).toBe("Todo ano");
  });
});

describe("validateRuleDraft", () => {
  it("starts a new rule today, monthly, with no end", () => {
    expect(newRuleDraft(TODAY)).toMatchObject({
      endsOn: "",
      frequency: "monthly",
      startsOn: TODAY,
    });
  });

  it("returns the exact input for a valid draft", () => {
    const result = validateRuleDraft(draft({ payee: " Imobiliária " }), {
      fixedStart: false,
      today: TODAY,
    });
    expect(result.errors).toEqual({});
    expect(result.input).toEqual({
      amount: "1500.50",
      categoryId: CATEGORY,
      description: "Aluguel",
      endsOn: null,
      frequency: "monthly",
      payee: "Imobiliária",
      startsOn: TODAY,
    });
  });

  it("reports the amount, category and description next to their fields", () => {
    const result = validateRuleDraft(
      draft({ amount: "10,505", categoryId: "", description: " " }),
      { fixedStart: false, today: TODAY }
    );
    expect(result.input).toBeNull();
    expect(Object.keys(result.errors).sort()).toEqual([
      "amount",
      "categoryId",
      "description",
    ]);
  });

  it("refuses an end date before the start", () => {
    const result = validateRuleDraft(
      draft({ endsOn: "2026-10-13", startsOn: TODAY }),
      { fixedStart: false, today: TODAY }
    );
    expect(result.errors.endsOn).toBeDefined();
    expect(result.input).toBeNull();
  });

  it("accepts an end date equal to the start", () => {
    const result = validateRuleDraft(draft({ endsOn: TODAY }), {
      fixedStart: false,
      today: TODAY,
    });
    expect(result.input?.endsOn).toBe(TODAY);
  });

  it("keeps the start date inside the window a new rule may use", () => {
    const options = { fixedStart: false, today: TODAY };
    expect(
      validateRuleDraft(draft({ startsOn: "1999-12-31" }), options).errors
        .startsOn
    ).toBeDefined();
    expect(
      validateRuleDraft(draft({ startsOn: "2027-10-16" }), options).errors
        .startsOn
    ).toBeDefined();
    expect(
      validateRuleDraft(draft({ startsOn: "2027-10-15" }), options).errors
        .startsOn
    ).toBeUndefined();
    expect(
      validateRuleDraft(draft({ startsOn: "2026-02-30" }), options).errors
        .startsOn
    ).toBeDefined();
  });

  it("does not re-check the stored start date when editing", () => {
    const result = validateRuleDraft(draft({ startsOn: "2001-01-31" }), {
      fixedStart: true,
      today: TODAY,
    });
    expect(result.errors.startsOn).toBeUndefined();
    expect(result.input).not.toBeNull();
  });

  it("counts code points, not UTF-16 units, in the text limits", () => {
    const result = validateRuleDraft(
      draft({ description: "😀".repeat(200), payee: "😀".repeat(120) }),
      { fixedStart: false, today: TODAY }
    );
    expect(result.errors.description).toBeUndefined();
    expect(result.errors.payee).toBeUndefined();
    const tooLong = validateRuleDraft(
      draft({ description: "a".repeat(201), payee: "b".repeat(121) }),
      { fixedStart: false, today: TODAY }
    );
    expect(tooLong.errors.description).toBeDefined();
    expect(tooLong.errors.payee).toBeDefined();
  });
});

describe("validateRuleDraft texts", () => {
  const options = { fixedStart: false, today: TODAY };

  it("says each start date refusal in these exact words", () => {
    expect(
      validateRuleDraft(draft({ startsOn: "2026-02-30" }), options).errors
        .startsOn
    ).toBe("Informe uma data de início válida.");
    expect(
      validateRuleDraft(draft({ startsOn: "1999-12-31" }), options).errors
        .startsOn
    ).toBe("A data de início não pode ser anterior a 2000.");
    expect(
      validateRuleDraft(draft({ startsOn: "2027-10-16" }), options).errors
        .startsOn
    ).toBe("A data de início pode ser no máximo um ano à frente.");
  });

  it("says each end date refusal in these exact words", () => {
    expect(
      validateRuleDraft(draft({ endsOn: "2026-02-30" }), options).errors.endsOn
    ).toBe("Informe uma data de término válida ou deixe em branco.");
    expect(
      validateRuleDraft(draft({ endsOn: "2026-10-13" }), options).errors.endsOn
    ).toBe("O término não pode ser antes do início.");
  });

  it("says each description and payee refusal in these exact words", () => {
    expect(
      validateRuleDraft(draft({ description: "  " }), options).errors
        .description
    ).toBe("Descreva a despesa recorrente.");
    expect(
      validateRuleDraft(draft({ description: "a".repeat(201) }), options).errors
        .description
    ).toBe("Use no máximo 200 caracteres.");
    expect(
      validateRuleDraft(draft({ payee: "b".repeat(121) }), options).errors.payee
    ).toBe("Use no máximo 120 caracteres.");
  });

  it("asks for a category and refuses the amount in these exact words", () => {
    const { errors } = validateRuleDraft(
      draft({ amount: "", categoryId: "" }),
      options
    );
    expect(errors.categoryId).toBe("Escolha uma categoria.");
    expect(errors.amount).toBe("Informe o valor da despesa.");
  });
});
