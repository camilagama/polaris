import { describe, expect, it } from "vitest";
import {
  InvalidPaymentProfileError,
  normalizePaymentProfile,
  type PaymentProfileForSale,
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

const cardRuleId = "fd8f4aa6-9c91-4576-a48a-9fa770b95257";

function profileWithCardRule(installments: number): PaymentProfileForSale {
  return {
    id: "64a12b6d-c7c1-40cb-b944-85fdced3bcf0",
    name: "Stone",
    rules: [
      {
        anticipationFee: { fixedAmount: null, mode: "none", percentage: null },
        expectedSettlementDays: 30,
        id: cardRuleId,
        installmentPlan: "merchant",
        installments,
        method: "credit_card",
        processingFee: { fixedAmount: null, mode: "none", percentage: null },
      },
    ],
    version: 1,
  };
}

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

  it("counts the name after trimming the spaces at the ends", () => {
    const name = emoji.repeat(maxProfileNameLength);
    expect(
      normalizePaymentProfile({ name: `  ${name}  `, rules: [pixRule] }).name
    ).toBe(name);
  });
});

describe("snapshotPaymentProfileForSale card installments", () => {
  it.each([0, maxInstallments + 1])(
    "refuses %i installments",
    (installments) => {
      expect(() =>
        snapshotPaymentProfileForSale(
          "10.00",
          cardPayment(installments),
          profileWithCardRule(installments)
        )
      ).toThrow(InvalidPaymentProfileError);
    }
  );

  it.each([1, maxInstallments])(
    "accepts %i installments and matches the card rule",
    (installments) => {
      const snapshot = snapshotPaymentProfileForSale(
        "10.00",
        cardPayment(installments),
        profileWithCardRule(installments)
      );
      expect(snapshot.paymentProfileRuleId).toBe(cardRuleId);
      expect(snapshot.expectedSettlementDays).toBe(30);
    }
  );
});
