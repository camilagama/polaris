import { describe, expect, it } from "vitest";
import {
  newRuleDraft,
  type RuleDraft,
  validateRuleDraft,
} from "./expense-rule-model";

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

const creating = { fixedStart: false, today: TODAY };

describe("o recebedor em branco de uma regra", () => {
  it("vai para a API como null, sem os espaços", () => {
    const result = validateRuleDraft(draft({ payee: "   " }), creating);

    expect(result.errors).toEqual({});
    expect(result.input?.payee).toBeNull();
  });

  it("vai para a API sem os espaços das pontas quando tem texto", () => {
    const result = validateRuleDraft(
      draft({ payee: "  Imobiliária  " }),
      creating
    );

    expect(result.input?.payee).toBe("Imobiliária");
  });
});

describe("o término de uma regra com o início inválido", () => {
  it("não reclama do término quando o início é anterior a 2000", () => {
    const result = validateRuleDraft(
      draft({ endsOn: "1999-06-01", startsOn: "1999-12-31" }),
      creating
    );

    expect(result.errors.startsOn).toBe(
      "A data de início não pode ser anterior a 2000."
    );
    expect(result.errors.endsOn).toBeUndefined();
    expect(result.input).toBeNull();
  });

  it("não reclama do término quando o início não é uma data", () => {
    const result = validateRuleDraft(
      draft({ endsOn: "2026-02-01", startsOn: "2026-02-30" }),
      creating
    );

    expect(result.errors.startsOn).toBe("Informe uma data de início válida.");
    expect(result.errors.endsOn).toBeUndefined();
  });
});
