import type { PaymentProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  addAdjustment,
  adjustmentFieldKey,
  createBlankSaleForm,
  type EvaluationContext,
  evaluateSaleForm,
  formFieldKeys,
  itemFieldKey,
  NO_PROFILE_CHOICE,
  type SaleFormState,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  selectSecondPaymentMethod,
  selectSecondProfileChoice,
  setFirstPartAmount,
  setSecondPartAmount,
  startSplit,
  updateAdjustment,
  updateItem,
  updatePayment,
} from "./sale-form-model";
import { splitFieldKeys } from "./sale-split-model";

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";
const profileId = "44444444-4444-4444-8444-444444444444";

const profile: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  id: profileId,
  name: "Maquininha Aurora",
  organizationId: "org_1",
  rules: [],
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 3,
};

const context = (
  profiles: readonly PaymentProfileReadModel[] = [profile]
): EvaluationContext => ({ profiles, stock: {} });

/** A complete sale: 2 × 49,90 paid with Pix and no profile, 99,80 in all. */
function validForm(): SaleFormState {
  let form = createBlankSaleForm(() => "line-1");
  form = selectItemProduct(form, "line-1", productId);
  form = selectItemVariant(form, "line-1", variantId, "Camiseta Azul");
  form = updateItem(form, "line-1", {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "49,90",
    quantity: "2",
  });
  form = selectPaymentMethod(form, "pix");
  return selectProfileChoice(form, NO_PROFILE_CHOICE, []);
}

function errorsOf(
  form: SaleFormState,
  showRequired: boolean,
  profiles?: readonly PaymentProfileReadModel[]
) {
  return evaluateSaleForm(form, context(profiles), { showRequired }).errors;
}

/** A sale of 99,80 paid in two parts: the first in Pix, the second in cash, neither with a profile. */
function splitForm(first: string, second: string | null): SaleFormState {
  let form = startSplit(validForm());
  form = setFirstPartAmount(form, first, "99.80");
  if (second !== null) {
    form = setSecondPartAmount(form, second, "99.80");
  }
  form = selectSecondPaymentMethod(form, "cash");
  return selectSecondProfileChoice(form, NO_PROFILE_CHOICE, []);
}

const quantityKey = itemFieldKey("line-1", "quantity");

describe("a field that is only not filled in yet stays quiet until the person tries to confirm", () => {
  it.each([
    [
      "a quantity left empty",
      (form: SaleFormState) => updateItem(form, "line-1", { quantity: "" }),
      quantityKey,
    ],
    [
      "a product chosen without its variant",
      (form: SaleFormState) => selectItemProduct(form, "line-1", productId),
      itemFieldKey("line-1", "variant"),
    ],
    [
      "a price left empty",
      (form: SaleFormState) =>
        updateItem(form, "line-1", { listedUnitPrice: "" }),
      itemFieldKey("line-1", "listedUnitPrice"),
    ],
    [
      "a card with its installments but not who splits them",
      (form: SaleFormState) =>
        updatePayment(selectPaymentMethod(form, "credit_card"), {
          installmentPlan: "",
          installments: "3",
        }),
      formFieldKeys.installmentPlan,
    ],
    [
      "a card with no installments typed",
      (form: SaleFormState) =>
        updatePayment(selectPaymentMethod(form, "credit_card"), {
          installmentPlan: "merchant",
          installments: "",
        }),
      formFieldKeys.installments,
    ],
    [
      "a percentage adjustment with no value",
      (form: SaleFormState) =>
        updateAdjustment(addAdjustment(form, "adj-1"), "adj-1", {
          kind: "discount",
          value: "",
          valueType: "percentage",
        }),
      adjustmentFieldKey("adj-1"),
    ],
  ])("hides %s, and shows it after the attempt", (_label, change, key) => {
    const form = change(validForm());

    expect(errorsOf(form, false)[key]).toBeUndefined();
    expect(errorsOf(form, true)[key]).toBeDefined();
  });
});

describe("a field that is wrong shows at once, before any attempt", () => {
  it.each([
    [
      "a quantity above the limit",
      (form: SaleFormState) =>
        updateItem(form, "line-1", { quantity: "2147483648" }),
      quantityKey,
      "A quantidade máxima é 2.147.483.647.",
    ],
    [
      "a price with three decimals",
      (form: SaleFormState) =>
        updateItem(form, "line-1", { listedUnitPrice: "1,234" }),
      itemFieldKey("line-1", "listedUnitPrice"),
      "Use até 2 casas decimais, com vírgula ou ponto (ex.: 49,90).",
    ],
    [
      "a price with a dot out of place",
      (form: SaleFormState) =>
        updateItem(form, "line-1", { listedUnitPrice: "12.34,50" }),
      itemFieldKey("line-1", "listedUnitPrice"),
      "Use até 2 casas decimais, com vírgula ou ponto (ex.: 49,90).",
    ],
    [
      "a price above the limit of 18 whole digits",
      (form: SaleFormState) =>
        updateItem(form, "line-1", {
          listedUnitPrice: `${"9".repeat(19)},00`,
        }),
      itemFieldKey("line-1", "listedUnitPrice"),
      "O valor é grande demais.",
    ],
    [
      "installments that are not a number",
      (form: SaleFormState) =>
        updatePayment(selectPaymentMethod(form, "credit_card"), {
          installmentPlan: "merchant",
          installments: "abc",
        }),
      formFieldKeys.installments,
      "Use um número inteiro de 1 a 2.147.483.647.",
    ],
    [
      "a percentage with seven decimals",
      (form: SaleFormState) =>
        updateAdjustment(addAdjustment(form, "adj-1"), "adj-1", {
          kind: "discount",
          value: "1,1234567",
          valueType: "percentage",
        }),
      adjustmentFieldKey("adj-1"),
      "Use até 6 casas decimais, em pontos percentuais (ex.: 2,5 = 2,5%).",
    ],
  ])("shows %s", (_label, change, key, message) => {
    expect(errorsOf(change(validForm()), false)[key]).toBe(message);
  });

  it("shows a chosen profile that is no longer on the list", () => {
    const form = selectProfileChoice(validForm(), profileId, [profile]);

    expect(errorsOf(form, false, [])[formFieldKeys.profile]).toBeDefined();
  });

  it("shows a chosen profile whose change the person still has to review", () => {
    const form = validForm();
    const reviewing: SaleFormState = {
      ...form,
      profile: { choice: profileId, reviewNotice: "mudou", seenVersion: 2 },
    };

    expect(errorsOf(reviewing, false)[formFieldKeys.profile]).toBeDefined();
  });

  it("shows discounts above the subtotal", () => {
    let form = addAdjustment(validForm(), "adj-1");
    form = updateAdjustment(form, "adj-1", {
      kind: "discount",
      value: "1000,00",
      valueType: "fixed",
    });

    expect(errorsOf(form, false)[formFieldKeys.adjustments]).toBe(
      "O total de descontos não pode ser maior que o subtotal."
    );
  });

  it("asks for the value in reais when a fixed adjustment has no value", () => {
    const form = updateAdjustment(
      addAdjustment(validForm(), "adj-1"),
      "adj-1",
      {
        kind: "discount",
        value: "",
        valueType: "fixed",
      }
    );

    expect(errorsOf(form, true)[adjustmentFieldKey("adj-1")]).toBe(
      "Informe o valor em reais."
    );
  });

  it("shows a total above the limit of 18 whole digits", () => {
    const form = updateItem(validForm(), "line-1", {
      chargedUnitPrice: "999999999999999999,00",
      listedUnitPrice: "999999999999999999,00",
    });

    expect(errorsOf(form, false)[formFieldKeys.totals]).toBe(
      "Algum valor ou o total da venda é grande demais."
    );
  });

  it("shows a percentage on a freight, which only a fixed amount can be", () => {
    const form: SaleFormState = {
      ...validForm(),
      adjustments: [
        {
          draftId: "adj-1",
          kind: "freight",
          value: "5",
          valueType: "percentage",
        },
      ],
    };

    expect(errorsOf(form, false)[formFieldKeys.adjustments]).toBe(
      "Revise os ajustes: os valores devem ser positivos e percentual só vale para desconto e acréscimo."
    );
  });
});

describe("the amounts of a sale paid in two parts", () => {
  it("shows a part of zero reais at once", () => {
    const errors = errorsOf(splitForm("0", null), false);

    expect(errors[splitFieldKeys.firstAmount]).toBeDefined();
  });

  it("shows parts that do not add up to the total at once", () => {
    const errors = errorsOf(splitForm("10,00", "10,00"), false);

    expect(errors[splitFieldKeys.secondAmount]).toBe(
      "A soma das partes precisa ser R$ 99,80. Falta R$ 79,80."
    );
  });

  it("shows a second part left with nothing when the first takes the whole total", () => {
    const errors = errorsOf(splitForm("99,80", null), false);

    expect(errors[splitFieldKeys.secondAmount]).toBeDefined();
  });
});
