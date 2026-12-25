import { describe, expect, it } from "vitest";
import {
  addAdjustment,
  createBlankSaleForm,
  evaluateSaleForm,
  NO_PROFILE_CHOICE,
  parseMoneyText,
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
} from "./sale-form-model";

const PRODUCT = "11111111-1111-4111-8111-111111111111";
const VARIANT = "22222222-2222-4222-8222-222222222222";

function ids() {
  let next = 0;
  return () => {
    next += 1;
    return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  };
}

function saleAt(price: string): SaleFormState {
  let form = createBlankSaleForm(ids());
  const draftId = form.items[0]?.draftId ?? "";
  form = selectItemProduct(form, draftId, PRODUCT);
  form = selectItemVariant(form, draftId, VARIANT, "Bolsa de couro");
  form = updateItem(form, draftId, {
    chargedUnitPrice: price,
    listedUnitPrice: price,
    quantity: "1",
  });
  form = selectPaymentMethod(form, "pix");
  return selectProfileChoice(form, NO_PROFILE_CHOICE, []);
}

function withDiscount(form: SaleFormState, value: string): SaleFormState {
  return updateAdjustment(addAdjustment(form, "discount-1"), "discount-1", {
    kind: "discount",
    value,
    valueType: "fixed",
  });
}

const NOW = new Date("2026-12-25T15:00:00.000Z");

const evaluate = (form: SaleFormState) =>
  evaluateSaleForm(
    form,
    { profiles: [], stock: {} },
    { now: NOW, showRequired: true }
  );

describe("ponto de milhar com vírgula na Nova venda", () => {
  it("preço cobrado de 1.250,00 fecha o total em 1250,00", () => {
    const result = evaluate(saleAt("1.250,00"));

    expect(result.errors).toEqual({});
    expect(result.body?.items[0]?.chargedUnitPrice).toBe("1250.00");
    expect(result.body?.items[0]?.listedUnitPrice).toBe("1250.00");
    expect(result.summary?.totalDue).toBe("1250.00");
  });

  it("aceita 1.250,5 como 1250,50", () => {
    const result = evaluate(saleAt("1.250,5"));

    expect(result.body?.items[0]?.chargedUnitPrice).toBe("1250.50");
  });

  it("desconto em valor de 1.250,00 sai do total", () => {
    const result = evaluate(withDiscount(saleAt("2.500,00"), "1.250,00"));

    expect(result.errors).toEqual({});
    expect(result.body?.adjustments).toEqual([
      { kind: "discount", value: { amount: "1250.00", type: "fixed" } },
    ]);
    expect(result.summary?.totalDue).toBe("1250.00");
  });

  it("parte do pagamento de 1.250,00 entra como 1250.00 e as partes fecham o total", () => {
    let form = startSplit(saleAt("2.500,00"));
    form = setFirstPartAmount(form, "1.250,00", null);
    form = setSecondPartAmount(form, "1.250,00", null);
    form = selectSecondPaymentMethod(form, "cash");
    form = selectSecondProfileChoice(form, NO_PROFILE_CHOICE, []);
    const result = evaluate(form);

    expect(result.errors).toEqual({});
    expect(result.body?.payments?.map((part) => part.amount)).toEqual([
      "1250.00",
      "1250.00",
    ]);
  });

  it.each(["1.250", "1.234.567"])(
    "sem vírgula, %s segue recusado como preço, como antes",
    (text) => {
      expect(parseMoneyText(text)).toEqual({ kind: "invalid" });
    }
  );

  it.each(["12.50,00", "1.250,000", "R$ 1.250,00", "1,250.00", "1.250,"])(
    "continua recusando %s",
    (text) => {
      expect(parseMoneyText(text)).toEqual({ kind: "invalid" });
    }
  );

  it.each(["0.125,50", "001.250,00"])(
    "%s não é milhar (um grupo não começa com 0) e é recusado",
    (text) => {
      expect(parseMoneyText(text)).toEqual({ kind: "invalid" });
    }
  );

  it("acima do máximo, com ou sem ponto, a recusa é a mesma", () => {
    const tooLarge = { kind: "too_large" };

    expect(parseMoneyText("1000000000000000000,00")).toEqual(tooLarge);
    expect(parseMoneyText("1.000.000.000.000.000.000,00")).toEqual(tooLarge);
    expect(parseMoneyText("999.999.999.999.999.999,99")).toEqual({
      kind: "ok",
      value: "999999999999999999.99",
    });
  });
});
