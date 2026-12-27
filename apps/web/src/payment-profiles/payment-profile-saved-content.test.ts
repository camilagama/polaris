import { describe, expect, it } from "vitest";
import {
  blankFee,
  blankRule,
  type ProfileDraft,
  type RuleDraft,
  savedContentKey,
} from "./payment-profile-draft";

const pix = (changes: Partial<RuleDraft> = {}): RuleDraft => ({
  ...blankRule(),
  method: "pix",
  ...changes,
});
const credit = (installments: string): RuleDraft =>
  pix({
    installments,
    method: "credit_card",
    processingFee: {
      fixedAmount: "0,5",
      mode: "fixed_and_percentage",
      percentage: "4",
    },
  });
const form = (name: string, ...rules: RuleDraft[]): ProfileDraft => ({
  name,
  rules,
});

describe("o que um rascunho deixaria gravado", () => {
  it("é o mesmo com o nome sem pontas, as regras em outra ordem e o decimal como o servidor devolve", () => {
    const typed = form("  Maquininha ", pix(), credit("03"));
    const stored = credit("3");
    stored.processingFee = {
      fixedAmount: "0,50",
      mode: "fixed_and_percentage",
      percentage: "4.000000",
    };

    expect(savedContentKey(form("Maquininha", stored, pix()))).toBe(
      savedContentKey(typed)
    );
  });

  it("ignora o que o formulário esconde e não envia", () => {
    const leftOver = pix({
      installments: "6",
      processingFee: { ...blankFee(), fixedAmount: "2,00", percentage: "9" },
    });

    expect(savedContentKey(form("Pix", leftOver))).toBe(
      savedContentKey(form("Pix", pix()))
    );
  });

  it.each([
    ["o nome", form("Outra", credit("3"))],
    ["as parcelas", form("Maquininha", credit("4"))],
    ["uma regra a mais", form("Maquininha", credit("3"), pix())],
    [
      "a taxa",
      form("Maquininha", {
        ...credit("3"),
        processingFee: {
          fixedAmount: "0,5",
          mode: "fixed_and_percentage",
          percentage: "4,01",
        },
      }),
    ],
    [
      "o prazo",
      form("Maquininha", { ...credit("3"), expectedSettlementDays: "0" }),
    ],
  ])("muda quando muda %s", (_what, other) => {
    expect(savedContentKey(other)).not.toBe(
      savedContentKey(form("Maquininha", credit("3")))
    );
  });
});
