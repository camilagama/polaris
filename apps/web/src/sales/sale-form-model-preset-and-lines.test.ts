import { describe, expect, it } from "vitest";
import {
  addItem,
  createBlankSaleForm,
  isSaleFormDirty,
  removeItem,
  type SaleFormState,
  updateItem,
  withdrawSalePreset,
} from "./sale-form-model";

const blank = () => createBlankSaleForm(() => "line-1");

function withProfile(form: SaleFormState, choice: string): SaleFormState {
  return {
    ...form,
    profile: { choice, reviewNotice: null, seenVersion: null },
  };
}

describe("taking back what a preset chose for the person", () => {
  it("keeps the profile the old preset chose when the new preset chooses another one", () => {
    const form = withProfile(blank(), "profile-1");

    const result = withdrawSalePreset(
      form,
      { method: "", profileChoice: "profile-1", profileVersion: 1 },
      { method: "", profileChoice: "profile-2", profileVersion: 1 }
    );

    expect(result.profile.choice).toBe("profile-1");
  });
});

describe("whether the sale form holds anything the person did", () => {
  it("counts a chosen variant even when no product was recorded with it", () => {
    expect(
      isSaleFormDirty(updateItem(blank(), "line-1", { variantId: "variant-1" }))
    ).toBe(true);
  });

  it("counts one changed line among blank ones", () => {
    const two = addItem(blank(), "line-2");

    expect(isSaleFormDirty(two)).toBe(false);
    expect(isSaleFormDirty(updateItem(two, "line-2", { quantity: "2" }))).toBe(
      true
    );
  });

  it("counts an installment plan with nothing else set", () => {
    const form = blank();

    expect(
      isSaleFormDirty({
        ...form,
        payment: { ...form.payment, installmentPlan: "merchant" },
      })
    ).toBe(true);
  });
});

describe("removing a line of the sale", () => {
  it("keeps the other lines, not the removed one", () => {
    const two = addItem(blank(), "line-2");

    expect(removeItem(two, "line-1").items.map((item) => item.draftId)).toEqual(
      ["line-2"]
    );
  });
});
