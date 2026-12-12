import { MONEY_SCALE, PERCENTAGE_SCALE } from "@polaris/domain/money/money";
import { describe, expect, it } from "vitest";
import {
  addAdjustment,
  adjustmentFieldKey,
  createBlankSaleForm,
  evaluateSaleForm,
  NO_PROFILE_CHOICE,
  parseMoneyText,
  parsePercentageText,
  type SaleFormState,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateAdjustment,
  updateItem,
} from "./sale-form-model";

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";

function decimals(count: number) {
  return `1,${"1".repeat(count)}`;
}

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

function adjustmentError(valueType: "fixed" | "percentage", value: string) {
  const form = updateAdjustment(addAdjustment(validForm(), "adj-1"), "adj-1", {
    kind: "discount",
    value,
    valueType,
  });
  return evaluateSaleForm(
    form,
    { profiles: [], stock: {} },
    { showRequired: true }
  ).errors[adjustmentFieldKey("adj-1")];
}

describe("sale form decimal places follow the domain scales", () => {
  it("accepts a percentage with the domain scale and refuses one more decimal", () => {
    expect(parsePercentageText(decimals(PERCENTAGE_SCALE)).kind).toBe("ok");
    expect(parsePercentageText(decimals(PERCENTAGE_SCALE + 1)).kind).toBe(
      "invalid"
    );
  });

  it("accepts a money value with the domain scale and refuses one more decimal", () => {
    expect(parseMoneyText(decimals(MONEY_SCALE)).kind).toBe("ok");
    expect(parseMoneyText(decimals(MONEY_SCALE + 1)).kind).toBe("invalid");
  });

  it("names the percentage scale in the adjustment message", () => {
    expect(
      adjustmentError("percentage", decimals(PERCENTAGE_SCALE + 1))
    ).toContain(`até ${PERCENTAGE_SCALE} casas decimais`);
  });

  it("names the money scale in the adjustment message", () => {
    expect(adjustmentError("fixed", decimals(MONEY_SCALE + 1))).toContain(
      `até ${MONEY_SCALE} casas decimais`
    );
  });
});
