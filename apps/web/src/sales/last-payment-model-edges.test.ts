import { describe, expect, it } from "vitest";
import {
  lastPaymentKey,
  paymentOfSentForm,
  readLastPayment,
} from "./last-payment-model";
import { createBlankSaleForm, type SaleFormState } from "./sale-form-model";

/** Edges of what a device remembers of the last sale's payment. The values are written by hand. */
const ORG = "11111111-1111-4111-8111-111111111111";
const PROFILE = "22222222-2222-4222-8222-222222222222";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const removed: string[] = [];
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    removed,
    removeItem: (key: string) => {
      removed.push(key);
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function sentForm(
  method: SaleFormState["payment"]["method"],
  choice: string,
  seenVersion: number | null
): SaleFormState {
  const blank = createBlankSaleForm(() => "draft-1");
  return {
    ...blank,
    payment: { ...blank.payment, method },
    profile: { choice, reviewNotice: null, seenVersion },
  };
}

describe("reading what was remembered", () => {
  it("takes a payment profile that is at version 0", () => {
    const storage = memoryStorage({
      [lastPaymentKey(ORG)]: JSON.stringify({
        method: "pix",
        profile: { id: PROFILE, version: 0 },
      }),
    });

    expect(readLastPayment(storage, ORG)).toEqual({
      method: "pix",
      profile: { id: PROFILE, version: 0 },
    });
  });

  it("does not touch the storage when nothing was remembered", () => {
    const storage = memoryStorage();

    expect(readLastPayment(storage, ORG)).toBeNull();
    expect(storage.removed).toEqual([]);
  });
});

describe("what a sent sale leaves to remember", () => {
  it("leaves nothing while either the method or the profile is still blank", () => {
    expect(paymentOfSentForm(sentForm("", PROFILE, 7))).toBeNull();
    expect(paymentOfSentForm(sentForm("pix", "", 7))).toBeNull();
  });
});
