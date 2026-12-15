import { describe, expect, it } from "vitest";
import {
  applySalePreset,
  createBlankSaleForm,
  isSaleFormDirty,
  NO_SALE_PRESET,
  type SalePreset,
  updatePayment,
} from "./sale-form-model";

const CREDIT_PRESET: SalePreset = {
  method: "credit_card",
  profileChoice: "",
  profileVersion: null,
};

function sequentialIds() {
  let next = 0;
  return () => {
    next += 1;
    return `draft-${next}`;
  };
}

describe("isSaleFormDirty: installments typed on their own", () => {
  it("counts the installments typed when the method is the one the screen had already chosen", () => {
    const blank = createBlankSaleForm(sequentialIds());
    const preset = applySalePreset(blank, CREDIT_PRESET);

    expect(preset.payment.method).toBe("credit_card");
    expect(isSaleFormDirty(preset, CREDIT_PRESET)).toBe(false);
    expect(
      isSaleFormDirty(
        updatePayment(preset, { installments: "3" }),
        CREDIT_PRESET
      )
    ).toBe(true);
  });

  it("counts the installment plan picked on its own, in the same case", () => {
    const blank = createBlankSaleForm(sequentialIds());
    const preset = applySalePreset(blank, CREDIT_PRESET);

    expect(
      isSaleFormDirty(
        updatePayment(preset, { installmentPlan: "issuer" }),
        CREDIT_PRESET
      )
    ).toBe(true);
  });

  it("does not count an installments field left empty", () => {
    const blank = createBlankSaleForm(sequentialIds());
    const preset = applySalePreset(blank, CREDIT_PRESET);

    expect(
      isSaleFormDirty(
        updatePayment(preset, { installments: "" }),
        CREDIT_PRESET
      )
    ).toBe(false);
    expect(isSaleFormDirty(blank, NO_SALE_PRESET)).toBe(false);
  });
});
