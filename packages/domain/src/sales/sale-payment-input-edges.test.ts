import { describe, expect, it } from "vitest";
import {
  InvalidSalePaymentError,
  normalizeSalePayment,
  type SalePaymentInput,
} from "./sale-payment";

describe("the input of a sale payment", () => {
  it.each([
    ["nothing", null],
    ["undefined", undefined],
  ])("is refused as an invalid payment when it is %s", (_name, input) => {
    expect(() =>
      normalizeSalePayment(input as unknown as SalePaymentInput, "10")
    ).toThrow(InvalidSalePaymentError);
  });

  it("takes the same credit card payment when the anticipation request is true", () => {
    expect(
      normalizeSalePayment(
        {
          anticipationRequested: true,
          installmentPlan: "issuer",
          installments: 3,
          method: "credit_card",
        },
        "10"
      ).anticipationRequested
    ).toBe(true);
  });

  it.each([
    ["text", "yes"],
    ["a number", 1],
  ])(
    "refuses an anticipation request that is %s on a credit card",
    (_name, anticipationRequested) => {
      expect(() =>
        normalizeSalePayment(
          {
            anticipationRequested,
            installmentPlan: "issuer",
            installments: 3,
            method: "credit_card",
          } as unknown as SalePaymentInput,
          "10"
        )
      ).toThrow(InvalidSalePaymentError);
    }
  );
});
