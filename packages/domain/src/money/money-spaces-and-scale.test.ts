import { describe, expect, it } from "vitest";
import { DecimalAmount, DecimalAmountScaleError, Money } from "./money";

/**
 * Edges of the money type: an amount typed with spaces around it is the amount (the text is read without them before
 * its size and its shape are checked), and a scale that is not a whole number of places, or is below zero, builds no
 * decimal amount. The texts and numbers are written by hand.
 */
describe("an amount typed with spaces around it", () => {
  it("is read as money without the spaces, even when they make it longer than the limit of a text", () => {
    expect(Money.from("  12.50  ").minorUnits).toBe(1250n);
    expect(Money.from(`${" ".repeat(70)}1.50`).minorUnits).toBe(150n);
  });

  it("is read as a decimal amount without the spaces", () => {
    expect(DecimalAmount.from(" 1.5 ").toString()).toBe("1.5");
  });
});

describe("a decimal amount built from a coefficient and a scale", () => {
  it("is refused with a scale that is not a whole number of places", () => {
    expect(() => DecimalAmount.fromScaled(15n, 1.5)).toThrow(
      DecimalAmountScaleError
    );
  });

  it("is refused with a scale below zero", () => {
    expect(() => DecimalAmount.fromScaled(15n, -1)).toThrow(
      DecimalAmountScaleError
    );
  });
});
