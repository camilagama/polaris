import { describe, expect, it } from "vitest";
import { isWooviGlobalId, isWooviPayerCorrelationId } from "./ids";
import { INSTALLMENT_ID, SUBSCRIPTION_ID } from "./test-fixtures";

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const trailingPadding = /[=]+$/;
const KEY = "polaris-payer-0123456789abcdef0123456789abcdef";

/** Same bytes, other spelling: the unused low bit of the last base64 digit flipped. */
function otherSpelling(globalId: string): string {
  const unpadded = globalId.replace(trailingPadding, "");
  const last = unpadded.length - 1;
  const digit = ALPHABET.indexOf(unpadded.charAt(last));
  const flipped = digit % 2 === 0 ? digit + 1 : digit - 1;
  return (
    unpadded.slice(0, last) +
    ALPHABET.charAt(flipped) +
    globalId.slice(unpadded.length)
  );
}

describe("isWooviGlobalId: one resource, one spelling", () => {
  it.each([
    ["subscription", SUBSCRIPTION_ID],
    ["installment", INSTALLMENT_ID],
  ] as const)("refuses another spelling of the same %s ID", (kind, id) => {
    const variant = otherSpelling(id);

    expect(atob(variant)).toBe(atob(id));
    expect(variant).not.toBe(id);
    expect(isWooviGlobalId(kind, id)).toBe(true);
    expect(isWooviGlobalId(kind, variant)).toBe(false);
  });
});

describe("isWooviPayerCorrelationId: only a string", () => {
  it("accepts the key as a string", () => {
    expect(isWooviPayerCorrelationId(KEY)).toBe(true);
  });

  it.each([
    ["an array holding the key", [KEY]],
    ["an object that prints as the key", { toString: (): string => KEY }],
  ])("refuses %s", (_name, value) => {
    expect(isWooviPayerCorrelationId(value)).toBe(false);
  });
});
