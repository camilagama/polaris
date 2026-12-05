import { PAYMENT_FEE_MODES } from "@polaris/domain/sales/payment-profile";
import { describe, expect, it } from "vitest";
import { type FeeMode, hasFixed, hasPercentage } from "./payment-profile-draft";

const EXPECTED: Record<FeeMode, { fixed: boolean; percentage: boolean }> = {
  fixed: { fixed: true, percentage: false },
  fixed_and_percentage: { fixed: true, percentage: true },
  none: { fixed: false, percentage: false },
  percentage: { fixed: false, percentage: true },
  unknown: { fixed: false, percentage: false },
};

const fee = (mode: FeeMode) => ({ fixedAmount: "", mode, percentage: "" });

describe("fee mode fields", () => {
  it("has a row for every mode of the domain and no other", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...PAYMENT_FEE_MODES].sort());
  });

  it.each(PAYMENT_FEE_MODES)(
    "%s asks for the fixed amount only when it has one",
    (mode) => {
      expect(hasFixed(fee(mode))).toBe(EXPECTED[mode].fixed);
    }
  );

  it.each(PAYMENT_FEE_MODES)(
    "%s asks for the percentage only when it has one",
    (mode) => {
      expect(hasPercentage(fee(mode))).toBe(EXPECTED[mode].percentage);
    }
  );
});
