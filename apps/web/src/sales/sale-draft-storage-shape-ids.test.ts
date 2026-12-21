import { describe, expect, it } from "vitest";
import { isSaleFormState } from "./sale-draft-storage";

const VARIANT = "0199c2d0-0000-7000-8000-0000000000b1";
const PRODUCT = "0199c2d0-0000-7000-8000-0000000000f1";

const item = (draftId = "item-1") => ({
  chargedUnitPrice: "10,00",
  draftId,
  label: "Camiseta · Azul",
  listedUnitPrice: "10,00",
  productId: PRODUCT,
  quantity: "1",
  variantId: VARIANT,
});

const adjustment = (draftId = "adjustment-1") => ({
  draftId,
  kind: "discount",
  value: "5,00",
  valueType: "fixed",
});

const payment = () => ({
  anticipationRequested: false,
  installmentPlan: "",
  installments: "",
  method: "cash",
});

const profile = (seenVersion: unknown = null) => ({
  choice: "",
  reviewNotice: null,
  seenVersion,
});

function form(overrides: Record<string, unknown> = {}) {
  return {
    adjustments: [adjustment()],
    items: [item()],
    occurredAtLocal: "",
    payment: payment(),
    profile: profile(),
    split: null,
    ...overrides,
  };
}

describe("the sale draft shape check, ids and counts", () => {
  it("accepts the baseline form these cases vary", () => {
    expect(isSaleFormState(form())).toBe(true);
    expect(isSaleFormState(form({ profile: profile(3) }))).toBe(true);
  });

  it("refuses a cart with no line at all", () => {
    expect(isSaleFormState(form({ items: [] }))).toBe(false);
  });

  it("refuses an adjustment that shares its id with a line", () => {
    expect(
      isSaleFormState(
        form({ adjustments: [adjustment("item-1")], items: [item("item-1")] })
      )
    ).toBe(false);
  });

  it("refuses a profile version that is not a whole number", () => {
    expect(isSaleFormState(form({ profile: profile(1.5) }))).toBe(false);
  });
});
