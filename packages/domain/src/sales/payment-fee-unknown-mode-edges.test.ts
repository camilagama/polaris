import { describe, expect, it } from "vitest";
import {
  InvalidPaymentProfileError,
  normalizePaymentProfile,
} from "./payment-profile";

const noFee = { fixedAmount: null, mode: "none", percentage: null } as const;

function profileWithProcessingMode(mode: unknown) {
  return {
    name: "Modo de taxa",
    rules: [
      {
        anticipationFee: noFee,
        expectedSettlementDays: null,
        installmentPlan: null,
        installments: null,
        method: "pix",
        processingFee: { fixedAmount: null, mode, percentage: null },
      },
    ],
  } as unknown as Parameters<typeof normalizePaymentProfile>[0];
}

function profileWithAnticipationMode(mode: unknown) {
  const base = profileWithProcessingMode("none");
  return {
    ...base,
    rules: [
      {
        ...base.rules[0],
        anticipationFee: { fixedAmount: null, mode, percentage: null },
      },
    ],
  } as unknown as Parameters<typeof normalizePaymentProfile>[0];
}

describe("payment fee with an unknown mode", () => {
  it.each(["foo", "", "None", "percent"])(
    "refuses processing fee mode %j even with no amount or percentage",
    (mode) => {
      expect(() =>
        normalizePaymentProfile(profileWithProcessingMode(mode))
      ).toThrow(InvalidPaymentProfileError);
    }
  );

  it("refuses an unknown anticipation fee mode", () => {
    expect(() =>
      normalizePaymentProfile(profileWithAnticipationMode("foo"))
    ).toThrow(InvalidPaymentProfileError);
  });

  it.each([undefined, null, 7])(
    "refuses a fee mode that is not a string (%j)",
    (mode) => {
      expect(() =>
        normalizePaymentProfile(profileWithProcessingMode(mode))
      ).toThrow(InvalidPaymentProfileError);
    }
  );

  it("still accepts the modes that take no amounts", () => {
    for (const mode of ["none", "unknown"]) {
      const result = normalizePaymentProfile(profileWithProcessingMode(mode));
      expect(result.rules[0]?.processingFee).toEqual({
        fixedAmount: null,
        mode,
        percentage: null,
      });
    }
  });
});
