import { describe, expect, it } from "vitest";
import {
  normalizePaymentProfile,
  type PaymentProfileRuleInput,
} from "./payment-profile";

const none = { fixedAmount: null, mode: "none", percentage: null } as const;

const card = (
  installments: number,
  installmentPlan: "issuer" | "merchant"
): PaymentProfileRuleInput => ({
  anticipationFee: none,
  installmentPlan,
  installments,
  method: "credit_card",
  processingFee: none,
});

const profile = (rules: PaymentProfileRuleInput[]) =>
  normalizePaymentProfile({ name: "Maquininha", rules });

describe("the credit card rules of a payment profile", () => {
  it("takes a card rule whose installments are paid by the issuer", () => {
    expect(profile([card(3, "issuer")]).rules[0]?.installmentPlan).toBe(
      "issuer"
    );
  });

  it("takes the same installments under both plans", () => {
    expect(
      profile([card(3, "merchant"), card(3, "issuer")]).rules
    ).toHaveLength(2);
  });

  it("takes different installments under the same plan", () => {
    expect(
      profile([card(1, "merchant"), card(2, "merchant")]).rules
    ).toHaveLength(2);
  });
});
