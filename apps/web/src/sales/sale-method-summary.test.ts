import { describe, expect, it } from "vitest";
import {
  createBlankSaleForm,
  NO_PROFILE_CHOICE,
  evaluateSaleForm,
  type SaleFormState,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
  updatePayment,
} from "./sale-form-model";

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";

function creditCardForm(payment: {
  installmentPlan: "" | "merchant";
  installments: string;
}): SaleFormState {
  let next = 0;
  let form = createBlankSaleForm(() => {
    next += 1;
    return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  });
  const draftId = form.items[0]?.draftId ?? "";
  form = selectItemProduct(form, draftId, productId);
  form = selectItemVariant(form, draftId, variantId, "Camiseta — Azul / M");
  form = updateItem(form, draftId, {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "55,00",
    quantity: "1",
  });
  form = selectPaymentMethod(form, "credit_card");
  form = updatePayment(form, {
    anticipationRequested: false,
    installmentPlan: payment.installmentPlan,
    installments: payment.installments,
  });
  return selectProfileChoice(form, NO_PROFILE_CHOICE, []);
}

function methodText(form: SaleFormState): string {
  return evaluateSaleForm(
    form,
    { profiles: [], stock: {} },
    { showRequired: true }
  ).methodText;
}

describe("o resumo do cartão de crédito diz o que falta, sem marca de sistema", () => {
  it.each([
    [
      "nem parcelas nem quem parcela",
      { installmentPlan: "", installments: "" } as const,
      "Cartão de crédito · falta escolher as parcelas e quem parcela",
    ],
    [
      "só as parcelas",
      { installmentPlan: "", installments: "3" } as const,
      "Cartão de crédito · 3x · falta escolher quem parcela",
    ],
    [
      "só quem parcela",
      { installmentPlan: "merchant", installments: "" } as const,
      "Cartão de crédito · falta escolher as parcelas",
    ],
    [
      "parcelas só com espaços",
      { installmentPlan: "", installments: "  " } as const,
      "Cartão de crédito · falta escolher as parcelas e quem parcela",
    ],
    [
      "os dois escolhidos",
      { installmentPlan: "merchant", installments: "3" } as const,
      "Cartão de crédito · 3x · Parcelado pelo lojista",
    ],
  ])("%s", (_name, payment, expected) => {
    const text = methodText(creditCardForm(payment));
    expect(text).toBe(expected);
    expect(text).not.toContain("?");
  });
});
