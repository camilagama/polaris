import { describe, expect, it } from "vitest";
import {
  isSaleFormState,
  readSaleDraft,
  type SaleDraft,
  writeSaleDraft,
} from "./sale-draft-storage";
import {
  addAdjustment,
  createBlankSaleForm,
  type SaleFormState,
  selectPaymentMethod,
  updateItem,
} from "./sale-form-model";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const SAO_PAULO = "America/Sao_Paulo";
const VARIANT = "0199c2d0-0000-7000-8000-0000000000b1";
const PRODUCT = "0199c2d0-0000-7000-8000-0000000000f1";

function ids() {
  let next = 0;
  return () => {
    next += 1;
    return `draft-${next}`;
  };
}

function cart(): SaleFormState {
  const createId = ids();
  let form = createBlankSaleForm(createId);
  form = updateItem(form, "draft-1", {
    chargedUnitPrice: "49,90",
    label: "Camiseta · Azul",
    listedUnitPrice: "49,90",
    productId: PRODUCT,
    quantity: "2",
    variantId: VARIANT,
  });
  form = addAdjustment(form, createId());
  form = selectPaymentMethod(form, "pix");
  return form;
}

describe("the edges of the sale draft's recency and text limit", () => {
  // São Paulo is UTC−3: 23:00 there is 02:00Z of the next UTC day
  const START_2300 = "2026-11-11T02:00:00.000Z";
  const AFTER_TURN = "2026-11-11T03:05:00.000Z";
  const at = (iso: string) => new Date(iso);

  const open = (updatedAt: string, now: Date) => {
    const storage = memoryStorage();
    const draft: SaleDraft = {
      form: cart(),
      startedAt: START_2300,
      updatedAt,
    };
    writeSaleDraft(storage, ORG, draft);
    return { read: readSaleDraft(storage, ORG, now, SAO_PAULO) };
  };

  it("a change at the very instant of the clock (age zero) counts as recent", () => {
    const { read } = open(AFTER_TURN, at(AFTER_TURN));

    expect(read.kind).toBe("restored");
  });

  it("a text of exactly 2000 characters is valid and 2001 is not", () => {
    const withLabel = (label: string): SaleFormState =>
      updateItem(cart(), "draft-1", { label });

    expect(isSaleFormState(withLabel("x".repeat(2000)))).toBe(true);
    expect(isSaleFormState(withLabel("x".repeat(2001)))).toBe(false);
  });
});
