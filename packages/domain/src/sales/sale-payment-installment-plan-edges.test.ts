import { describe, expect, it } from "vitest";
import {
  InvalidSalePaymentError,
  normalizeSalePayment,
  SALE_PAYMENT_METHODS,
} from "./sale-payment";

const NOT_CARD = SALE_PAYMENT_METHODS.filter(
  (method) => method !== "credit_card"
);

describe("the installment plan of a payment that is not a credit card", () => {
  it("covers every method but the credit card", () => {
    expect(NOT_CARD).toEqual([
      "pix",
      "cash",
      "debit_card",
      "bank_transfer",
      "other",
    ]);
  });

  it.each(NOT_CARD)(
    "keeps none for %s, whether it is left out or null",
    (method) => {
      expect(normalizeSalePayment({ method }, "10").installmentPlan).toBeNull();
      expect(
        normalizeSalePayment({ installmentPlan: null, method }, "10")
          .installmentPlan
      ).toBeNull();
    }
  );

  it.each(NOT_CARD)("refuses a plan for %s", (method) => {
    expect(() =>
      normalizeSalePayment({ installmentPlan: "merchant", method }, "10")
    ).toThrow(InvalidSalePaymentError);
    expect(() =>
      normalizeSalePayment({ installmentPlan: "issuer", method }, "10")
    ).toThrow(InvalidSalePaymentError);
    expect(() =>
      normalizeSalePayment({ installmentPlan: "" as never, method }, "10")
    ).toThrow(InvalidSalePaymentError);
  });
});

describe("the installment plan of a credit card payment", () => {
  const card = { installments: 2, method: "credit_card" } as const;

  it.each(["merchant", "issuer"] as const)(
    "takes the %s",
    (installmentPlan) => {
      expect(
        normalizeSalePayment({ ...card, installmentPlan }, "10").installmentPlan
      ).toBe(installmentPlan);
    }
  );

  it("refuses a plan that is left out", () => {
    expect(() => normalizeSalePayment(card, "10")).toThrow(
      InvalidSalePaymentError
    );
  });

  it("refuses a null plan", () => {
    expect(() =>
      normalizeSalePayment({ ...card, installmentPlan: null }, "10")
    ).toThrow(InvalidSalePaymentError);
  });

  it.each(["bank", "", "Merchant"])("refuses the unknown plan %j", (plan) => {
    expect(() =>
      normalizeSalePayment({ ...card, installmentPlan: plan as never }, "10")
    ).toThrow(InvalidSalePaymentError);
  });
});
