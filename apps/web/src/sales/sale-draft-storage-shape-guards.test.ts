import { describe, expect, it } from "vitest";
import { isSaleFormState } from "./sale-draft-storage";
import { MAX_SALE_ADJUSTMENTS, MAX_SALE_ITEMS } from "./sale-form-model";

const VARIANT = "0199c2d0-0000-7000-8000-0000000000b1";
const PRODUCT = "0199c2d0-0000-7000-8000-0000000000f1";

const item = () => ({
  chargedUnitPrice: "10,00",
  draftId: "item-1",
  label: "Camiseta · Azul",
  listedUnitPrice: "10,00",
  productId: PRODUCT,
  quantity: "1",
  variantId: VARIANT,
});

const adjustment = () => ({
  draftId: "adjustment-1",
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

const profile = () => ({
  choice: "",
  reviewNotice: null as unknown,
  seenVersion: null as unknown,
});

function form(overrides: Record<string, unknown> = {}) {
  return {
    adjustments: [adjustment()],
    items: [item()],
    occurredAtLocal: "",
    payment: payment(),
    profile: profile(),
    split: null as unknown,
    ...overrides,
  };
}

const split = (overrides: Record<string, unknown> = {}) => ({
  firstAmount: "30,00",
  second: {
    amount: "40,00" as unknown,
    payment: payment(),
    profile: profile(),
  },
  totalSeen: "70,00" as unknown,
  ...overrides,
});

describe("the sale draft shape check, adjustment by adjustment", () => {
  it.each([
    ["an extra field", { ...adjustment(), note: "x" }],
    ["an id that is not text", { ...adjustment(), draftId: 5 }],
    ["an empty id", { ...adjustment(), draftId: "" }],
    ["a kind the screen does not offer", { ...adjustment(), kind: "gift" }],
    ["a value that is not text", { ...adjustment(), value: 5 }],
  ])("refuses an adjustment with %s", (_name, bad) => {
    expect(isSaleFormState(form({ adjustments: [bad] }))).toBe(false);
  });
});

describe("the sale draft shape check, profile by profile", () => {
  it.each([
    ["an extra field", { ...profile(), note: "x" }],
    ["a choice that is not text", { ...profile(), choice: 5 }],
    ["a review notice that is not text", { ...profile(), reviewNotice: 5 }],
  ])("refuses a profile with %s", (_name, bad) => {
    expect(isSaleFormState(form({ profile: bad }))).toBe(false);
  });
});

describe("the sale draft shape check, split by split", () => {
  it("accepts a second part with no amount typed yet and a split with no total seen, and one with both as text", () => {
    expect(isSaleFormState(form({ split: split() }))).toBe(true);
    expect(
      isSaleFormState(
        form({
          split: split({
            second: { ...split().second, amount: null },
            totalSeen: null,
          }),
        })
      )
    ).toBe(true);
  });

  it("refuses an amount or a total that is neither text nor empty", () => {
    expect(
      isSaleFormState(
        form({ split: split({ second: { ...split().second, amount: 40 } }) })
      )
    ).toBe(false);
    expect(isSaleFormState(form({ split: split({ totalSeen: 70 }) }))).toBe(
      false
    );
  });
});

describe("the sale draft shape check, list by list", () => {
  const rows = (base: object, prefix: string, count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...base,
      draftId: `${prefix}-${index}`,
    }));

  it("takes exactly the most lines and the most adjustments a sale holds, and not one more of either", () => {
    const items = rows(item(), "item", MAX_SALE_ITEMS);
    const adjustments = rows(adjustment(), "adjustment", MAX_SALE_ADJUSTMENTS);
    expect(isSaleFormState(form())).toBe(true);
    expect(isSaleFormState(form({ adjustments, items }))).toBe(true);
    expect(
      isSaleFormState(form({ items: rows(item(), "item", MAX_SALE_ITEMS + 1) }))
    ).toBe(false);
    expect(
      isSaleFormState(
        form({
          adjustments: rows(
            adjustment(),
            "adjustment",
            MAX_SALE_ADJUSTMENTS + 1
          ),
        })
      )
    ).toBe(false);
  });

  it("refuses a cart where only one of the lines is broken", () => {
    expect(
      isSaleFormState(
        form({
          items: [item(), { ...item(), draftId: "item-2", quantity: 3 }],
        })
      )
    ).toBe(false);
  });

  it("refuses the nil id and keeps the empty id of a line with nothing chosen", () => {
    const nil = "00000000-0000-0000-0000-000000000000";
    expect(
      isSaleFormState(form({ items: [{ ...item(), productId: nil }] }))
    ).toBe(false);
    expect(
      isSaleFormState(form({ items: [{ ...item(), variantId: nil }] }))
    ).toBe(false);
    expect(
      isSaleFormState(form({ items: [{ ...item(), productId: "" }] }))
    ).toBe(true);
  });
});
