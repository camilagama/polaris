import { SALE_PAYMENT_METHODS } from "@polaris/domain/sales/sale-payment";
import { describe, expect, it } from "vitest";
import { PAYMENT_METHOD_NAMES } from "./payment-method-names";

describe("PAYMENT_METHOD_NAMES", () => {
  it("keeps the six methods and their names in the order shown on screen", () => {
    expect(PAYMENT_METHOD_NAMES).toEqual([
      ["pix", "Pix"],
      ["cash", "Dinheiro"],
      ["credit_card", "Cartão de crédito"],
      ["debit_card", "Cartão de débito"],
      ["bank_transfer", "Transferência bancária"],
      ["other", "Outro"],
    ]);
  });

  it("covers exactly the methods of the domain", () => {
    expect(PAYMENT_METHOD_NAMES.map(([id]) => id)).toEqual([
      ...SALE_PAYMENT_METHODS,
    ]);
  });
});
