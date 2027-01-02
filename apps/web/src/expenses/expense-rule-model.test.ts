import { describe, expect, it } from "vitest";
import {
  catchUpHint,
  newRuleDraft,
  type RuleDraft,
  ruleCreatedText,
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

describe("catchUpHint", () => {
  const today = "2027-01-01";
  const hint = (overrides: Partial<RuleDraft> = {}) =>
    catchUpHint(draft({ startsOn: "2026-01-05", ...overrides }), today);

  it("says how many a monthly rule launches at once, with the first and last day", () => {
    expect(hint()).toBe(
      "Ao salvar, 12 despesas serão lançadas de uma vez, de 05/01/2026 a 05/12/2026."
    );
  });

  it("counts by the frequency", () => {
    expect(hint({ frequency: "weekly", startsOn: "2026-12-18" })).toBe(
      "Ao salvar, 3 despesas serão lançadas de uma vez, de 18/12/2026 a 01/01/2027."
    );
    expect(hint({ frequency: "yearly", startsOn: "2024-02-29" })).toBe(
      "Ao salvar, 3 despesas serão lançadas de uma vez, de 29/02/2024 a 28/02/2026."
    );
  });

  it("stops at an end date before today", () => {
    expect(hint({ endsOn: "2026-03-05" })).toBe(
      "Ao salvar, 3 despesas serão lançadas de uma vez, de 05/01/2026 a 05/03/2026."
    );
    expect(hint({ endsOn: "2026-03-04" })).toBe(
      "Ao salvar, 2 despesas serão lançadas de uma vez, de 05/01/2026 a 05/02/2026."
    );
  });

  it("stops at today when the end date is later or is not a date", () => {
    expect(hint({ endsOn: "2027-12-05" })).toBe(hint());
    expect(hint({ endsOn: "2026-02-30" })).toBe(hint());
  });

  it("says nothing when at most one is due or a date is not usable", () => {
    expect(hint({ startsOn: today })).toBeNull();
    expect(hint({ startsOn: "2027-02-01" })).toBeNull();
    expect(hint({ startsOn: "2026-12-05" })).toBeNull();
    expect(hint({ startsOn: "" })).toBeNull();
    expect(hint({ startsOn: "2026-02-30" })).toBeNull();
    expect(hint({ startsOn: "1999-12-31" })).toBeNull();
    expect(hint({ endsOn: "2026-02-04" })).toBeNull();
    expect(hint({ endsOn: "2025-12-31" })).toBeNull();
  });

  it("says the count at the 500 of one pass", () => {
    // `2017-06-09` is the 500th Friday counting back from `2027-01-01`
    expect(hint({ frequency: "weekly", startsOn: "2017-06-09" })).toBe(
      "Ao salvar, 500 despesas serão lançadas de uma vez, de 09/06/2017 a 01/01/2027."
    );
  });

  // the server runs the passes one after another when the rule is created
  it("says the count above one pass", () => {
    expect(hint({ frequency: "weekly", startsOn: "2017-06-02" })).toBe(
      "Ao salvar, 501 despesas serão lançadas de uma vez, de 02/06/2017 a 01/01/2027."
    );
  });

  it("counts from the earliest start accepted, with the thousands point", () => {
    // `2000-01-01` is a Saturday: the last one up to a Friday is six days before
    expect(hint({ frequency: "weekly", startsOn: "2000-01-01" })).toBe(
      "Ao salvar, 1.409 despesas serão lançadas de uma vez, de 01/01/2000 a 26/12/2026."
    );
  });
});

describe("ruleCreatedText", () => {
  it("says how many were launched from two on", () => {
    expect(ruleCreatedText(12)).toBe(
      "Recorrente criada. 12\u00a0despesas lançadas."
    );
    expect(ruleCreatedText(2)).toBe(
      "Recorrente criada. 2\u00a0despesas lançadas."
    );
    expect(ruleCreatedText(1305)).toBe(
      "Recorrente criada. 1.305\u00a0despesas lançadas."
    );
  });

  it("keeps the short notice for none or one", () => {
    expect(ruleCreatedText(0)).toBe("Recorrente criada.");
    expect(ruleCreatedText(1)).toBe("Recorrente criada.");
  });
});
