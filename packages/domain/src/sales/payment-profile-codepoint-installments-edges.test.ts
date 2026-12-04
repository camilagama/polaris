import { describe, expect, it } from "vitest";
import {
  InvalidPaymentProfileError,
  normalizePaymentProfile,
  snapshotPaymentProfileForSale,
} from "./payment-profile";

const emoji = "😀";
const maxProfileNameLength = 100;
const maxInstallments = 2_147_483_647;

const pixRule = {
  anticipationFee: { mode: "none" as const },
  method: "pix",
  processingFee: { mode: "none" as const },
};

function cardPayment(installments: number) {
  return {
    anticipationRequested: false,
    installmentPlan: "merchant" as const,
    installments,
    method: "credit_card",
  };
}

describe("the payment profile name limit counts code points", () => {
  it("accepts a name of exactly the limit made of characters outside the BMP", () => {
    const name = emoji.repeat(maxProfileNameLength);
    expect(name.length).toBe(maxProfileNameLength * 2);
    expect(normalizePaymentProfile({ name, rules: [pixRule] }).name).toBe(name);
  });

  it("refuses one code point past the limit", () => {
    const name = emoji.repeat(maxProfileNameLength + 1);
    expect(() => normalizePaymentProfile({ name, rules: [pixRule] })).toThrow(
      InvalidPaymentProfileError
    );
  });
});

describe("snapshotPaymentProfileForSale card installments", () => {
  it("refuses 0 installments and 2147483648", () => {
    for (const installments of [0, maxInstallments + 1]) {
      expect(() =>
        snapshotPaymentProfileForSale("10.00", cardPayment(installments), null)
      ).toThrow(InvalidPaymentProfileError);
    }
  });

  it("accepts 1 and 2147483647", () => {
    for (const installments of [1, maxInstallments]) {
      expect(() =>
        snapshotPaymentProfileForSale("10.00", cardPayment(installments), null)
      ).not.toThrow();
    }
  });
});
