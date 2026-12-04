import { describe, expect, it } from "vitest";
import {
  InvalidPaymentProfileError,
  normalizePaymentProfile,
  type PaymentProfileRuleInput,
  snapshotPaymentProfileForSale,
} from "./payment-profile";

const none = { fixedAmount: null, mode: "none", percentage: null } as const;

const rule = (
  overrides: Partial<PaymentProfileRuleInput>
): PaymentProfileRuleInput => ({
  anticipationFee: none,
  method: "pix",
  processingFee: none,
  ...overrides,
});

const profile = (rules: unknown[]) =>
  normalizePaymentProfile({ name: "Maquininha", rules: rules as never });

describe("the rules of a payment profile, at the edges", () => {
  it("refuses a null rule and a method the system does not know", () => {
    expect(() => profile([null])).toThrow(InvalidPaymentProfileError);
    expect(() => profile([rule({ method: "bitcoin" })])).toThrow(
      InvalidPaymentProfileError
    );
  });

  it("refuses a rule of another method that carries installments or a plan", () => {
    expect(() => profile([rule({ installments: 2 })])).toThrow(
      InvalidPaymentProfileError
    );
    expect(() => profile([rule({ installmentPlan: "issuer" })])).toThrow(
      InvalidPaymentProfileError
    );
  });

  it("takes a credit card in one installment, and in the highest PostgreSQL integer", () => {
    for (const installments of [1, 2_147_483_647]) {
      expect(
        profile([
          rule({
            installmentPlan: "merchant",
            installments,
            method: "credit_card",
          }),
        ]).rules[0]?.installments
      ).toBe(installments);
    }
  });
});

describe("the profile itself, at the edges", () => {
  const pix = rule({});

  it("refuses a null profile, one without rules, a blank name and an empty list of rules", () => {
    expect(() => normalizePaymentProfile(null as never)).toThrow(
      InvalidPaymentProfileError
    );
    expect(() => normalizePaymentProfile({ name: "Loja" } as never)).toThrow(
      InvalidPaymentProfileError
    );
    expect(() =>
      normalizePaymentProfile({ name: "   ", rules: [pix] })
    ).toThrow(InvalidPaymentProfileError);
    expect(() => normalizePaymentProfile({ name: "Loja", rules: [] })).toThrow(
      InvalidPaymentProfileError
    );
  });

  it("takes a name of exactly 100 characters, and refuses one of 101", () => {
    expect(
      normalizePaymentProfile({ name: "a".repeat(100), rules: [pix] }).name
    ).toHaveLength(100);
    expect(() =>
      normalizePaymentProfile({ name: "a".repeat(101), rules: [pix] })
    ).toThrow(InvalidPaymentProfileError);
  });
});

describe("a card sale, at the edge", () => {
  it("takes the highest PostgreSQL integer of installments", () => {
    expect(
      snapshotPaymentProfileForSale(
        "100.00",
        {
          anticipationRequested: false,
          installmentPlan: "issuer",
          installments: 2_147_483_647,
          method: "credit_card",
        },
        null
      ).processingFee.amount
    ).toBeNull();
  });
});
