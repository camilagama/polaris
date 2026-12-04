import { describe, expect, it } from "vitest";
import {
  calculatePaymentFee,
  InvalidPaymentProfileError,
  type NormalizedPaymentFeeConfiguration,
  snapshotPaymentProfileForSale,
} from "./payment-profile";

describe("the fields a payment fee mode allows", () => {
  it.each<
    [NormalizedPaymentFeeConfiguration["mode"], string | null, string | null]
  >([
    ["unknown", "1.00", null],
    ["unknown", null, "2.5"],
    ["none", "1.00", null],
    ["none", null, "2.5"],
    ["fixed", null, null],
    ["fixed", null, "2.5"],
    ["fixed", "1.00", "2.5"],
    ["percentage", null, null],
    ["percentage", "1.00", null],
    ["percentage", "1.00", "2.5"],
    ["fixed_and_percentage", "1.00", null],
    ["fixed_and_percentage", null, "2.5"],
  ])(
    "refuses the mode %s with fixed %s and percentage %s",
    (mode, fixedAmount, percentage) => {
      expect(() =>
        calculatePaymentFee("100.00", { fixedAmount, mode, percentage })
      ).toThrow(InvalidPaymentProfileError);
    }
  );

  it("refuses a null fee configuration", () => {
    expect(() => calculatePaymentFee("100.00", null as never)).toThrow(
      InvalidPaymentProfileError
    );
  });
});

describe("the fee of a sale that is worth nothing", () => {
  it("is zero with no fee, and the sale takes the unknown fee without a profile", () => {
    expect(
      calculatePaymentFee("0.00", {
        fixedAmount: null,
        mode: "none",
        percentage: null,
      }).amount
    ).toBe("0.00");
    expect(
      calculatePaymentFee("0.00", {
        fixedAmount: null,
        mode: "percentage",
        percentage: "2.5",
      }).amount
    ).toBe("0.00");
    expect(
      calculatePaymentFee("0.00", {
        fixedAmount: "1.00",
        mode: "fixed_and_percentage",
        percentage: "2.5",
      }).amount
    ).toBe("1.00");
    expect(
      snapshotPaymentProfileForSale(
        "0.00",
        {
          anticipationRequested: false,
          installmentPlan: null,
          installments: null,
          method: "pix",
        },
        null
      ).processingFee.mode
    ).toBe("unknown");
  });
});
