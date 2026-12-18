import type { PaymentProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  createBlankSaleForm,
  evaluateSaleForm,
  NO_PROFILE_CHOICE,
  type SaleFormState,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  selectSecondPaymentMethod,
  selectSecondProfileChoice,
  setFirstPartAmount,
  startSplit,
  updateItem,
  updateSecondPayment,
} from "./sale-form-model";

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";
const profileId = "44444444-4444-4444-8444-444444444444";
const NOW = new Date("2026-11-02T15:00:00.000Z");
const BRL_PREFIX = /^R\$\s/;
const noFee = { fixedAmount: null, mode: "none", percentage: null } as const;

function sequentialIds(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  };
}

const profile: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  id: profileId,
  name: "Maquininha Aurora",
  organizationId: "org_1",
  rules: [
    {
      anticipationFee: noFee,
      expectedSettlementDays: 30,
      id: "55555555-5555-4555-8555-555555555555",
      installmentPlan: "merchant",
      installments: 3,
      method: "credit_card",
      processingFee: {
        fixedAmount: "0.50",
        mode: "fixed_and_percentage",
        percentage: "2.99",
      },
    },
  ],
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 3,
};

function splitSale(): SaleFormState {
  let form = createBlankSaleForm(sequentialIds());
  const draftId = form.items[0]?.draftId ?? "";
  form = selectItemProduct(form, draftId, productId);
  form = selectItemVariant(form, draftId, variantId, "Camiseta — Azul / M");
  form = updateItem(form, draftId, {
    chargedUnitPrice: "100,00",
    listedUnitPrice: "100,00",
    quantity: "1",
  });
  form = selectPaymentMethod(form, "pix");
  form = selectProfileChoice(form, NO_PROFILE_CHOICE, []);
  form = startSplit(form);
  form = setFirstPartAmount(form, "40,00", null);
  return selectSecondPaymentMethod(form, "credit_card");
}

function evaluate(form: SaleFormState) {
  return evaluateSaleForm(
    form,
    { profiles: [profile], stock: {} },
    { now: NOW, showRequired: false }
  );
}

describe("o nome curto das partes no Resumo da venda dividida", () => {
  it("Pix é só 'Pix', sem apoio", () => {
    const [first] = evaluate(splitSale()).split?.parts ?? [];
    expect(first?.title).toBe("Pix");
    expect(first?.support).toBeNull();
  });

  it("crédito com parcelas e quem parcela é 'Crédito 3x' e a frase de quem parcela desce para o apoio", () => {
    const form = updateSecondPayment(splitSale(), {
      installmentPlan: "merchant",
      installments: "3",
    });
    const second = evaluate(form).split?.parts[1];
    expect(second?.title).toBe("Crédito 3x");
    expect(second?.support).toBe("Parcelado pelo lojista");
    expect(second?.methodText).toBe(
      "Cartão de crédito · 3x · Parcelado pelo lojista"
    );
  });

  it("o que falta escolher no crédito vai para o apoio, com o título só com o que já se sabe", () => {
    const none = evaluate(splitSale()).split?.parts[1];
    expect(none?.title).toBe("Crédito");
    expect(none?.support).toBe("falta escolher as parcelas e quem parcela");
    const noPlan = evaluate(
      updateSecondPayment(splitSale(), { installments: "3" })
    ).split?.parts[1];
    expect(noPlan?.title).toBe("Crédito 3x");
    expect(noPlan?.support).toBe("falta escolher quem parcela");
    const noInstallments = evaluate(
      updateSecondPayment(splitSale(), { installmentPlan: "issuer" })
    ).split?.parts[1];
    expect(noInstallments?.title).toBe("Crédito");
    expect(noInstallments?.support).toBe("falta escolher as parcelas");
  });
});

describe("a taxa de uma parte com valor e fórmula separados", () => {
  it("traz o valor e a fórmula 'R$ 0,50 + 2,99% da parte', sem o texto 'do valor da parte'", () => {
    let form = updateSecondPayment(splitSale(), {
      installmentPlan: "merchant",
      installments: "3",
    });
    form = selectSecondProfileChoice(form, profileId, [profile]);
    const processing = evaluate(form).split?.partPreviews[1]?.processing;
    expect(processing?.breakdown?.formula).toBe("R$ 0,50 + 2,99% da parte");
    expect(processing?.breakdown?.amount).toMatch(BRL_PREFIX);
    expect(processing?.text).toContain(processing?.breakdown?.amount ?? "?");
    expect(processing?.text).not.toContain("do valor da parte");
  });

  it("a venda de um pagamento separa o valor da fórmula, como a parte, e segue com o texto de antes", () => {
    let form = createBlankSaleForm(sequentialIds());
    const draftId = form.items[0]?.draftId ?? "";
    form = selectItemProduct(form, draftId, productId);
    form = selectItemVariant(form, draftId, variantId, "Camiseta — Azul / M");
    form = updateItem(form, draftId, {
      chargedUnitPrice: "100,00",
      listedUnitPrice: "100,00",
      quantity: "1",
    });
    form = selectPaymentMethod(form, "credit_card");
    form = {
      ...form,
      payment: {
        ...form.payment,
        installmentPlan: "merchant",
        installments: "3",
      },
    };
    form = selectProfileChoice(form, profileId, [profile]);
    const processing = evaluate(form).feePreview?.processing;
    expect(processing?.text).toContain("2,99% do total devido");
    expect(processing?.breakdown).toEqual({
      amount: "R$ 3,49",
      formula: "R$ 0,50 + 2,99% do total devido",
    });
  });
});
