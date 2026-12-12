import { MAX_MONEY_INTEGER_DIGITS } from "@polaris/domain/money/money";
import { describe, expect, it } from "vitest";
import {
  createBlankSaleForm,
  evaluateSaleForm,
  formFieldKeys,
  itemFieldKey,
  mapSaleSubmitError,
  NO_PROFILE_CHOICE,
  type SaleFormState,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";

const FIELD_LIMIT_TEXT = "O valor excede o limite de 18 dígitos inteiros.";
const TOTAL_LIMIT_TEXT =
  "Algum valor ou o total da venda excede o limite de 18 dígitos inteiros em BRL.";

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

function errorsOf(form: SaleFormState) {
  return evaluateSaleForm(
    form,
    { profiles: [], stock: {} },
    {
      showRequired: false,
    }
  ).errors;
}

describe("o limite de dígitos inteiros nas mensagens de Vendas segue o do domínio", () => {
  it("o valor de um campo acima do limite (moneyIssue)", () => {
    const form = updateItem(validForm(), "line-1", {
      listedUnitPrice: `${"9".repeat(MAX_MONEY_INTEGER_DIGITS + 1)},00`,
    });
    const message = errorsOf(form)[itemFieldKey("line-1", "listedUnitPrice")];

    expect(message).toContain(`${MAX_MONEY_INTEGER_DIGITS} dígitos inteiros`);
    expect(message).toBe(FIELD_LIMIT_TEXT);
  });

  it("o total da venda acima do limite (calculationIssue)", () => {
    const max = `${"9".repeat(MAX_MONEY_INTEGER_DIGITS)},00`;
    const form = updateItem(validForm(), "line-1", {
      chargedUnitPrice: max,
      listedUnitPrice: max,
    });
    const message = errorsOf(form)[formFieldKeys.totals];

    expect(message).toContain(`${MAX_MONEY_INTEGER_DIGITS} dígitos inteiros`);
    expect(message).toBe(TOTAL_LIMIT_TEXT);
  });

  it("o motivo sale_adjustment_limit devolvido pelo servidor (tabela de motivos)", () => {
    const { message } = mapSaleSubmitError(
      { code: "BAD_REQUEST", data: { reason: "sale_adjustment_limit" } },
      []
    );

    expect(message).toContain(`${MAX_MONEY_INTEGER_DIGITS} dígitos inteiros`);
    expect(message).toBe(TOTAL_LIMIT_TEXT);
  });
});
