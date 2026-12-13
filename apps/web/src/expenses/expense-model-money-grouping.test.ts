import { describe, expect, it } from "vitest";
import { type MoneyInputError, parseMoneyInput } from "./expense-model";

/**
 * The thousands separators of an amount typed in the expense form: "2.500,50" and "2,500.50" are the same amount,
 * a group is always three digits after at most three leading digits, and a first group of four digits is not an
 * amount. Every amount is written by hand.
 */
function accepted(raw: string): string | null {
  const result = parseMoneyInput(raw);
  return result.ok ? result.value : null;
}

function refusal(raw: string): MoneyInputError | null {
  const result = parseMoneyInput(raw);
  return result.ok ? null : result.error;
}

describe("an amount with the English thousands comma", () => {
  it("is read for every first digit, not only for 1", () => {
    expect(accepted("2,500.50")).toBe("2500.50");
    expect(accepted("9,999.99")).toBe("9999.99");
    expect(accepted("750,000.5")).toBe("750000.50");
    expect(accepted("5,000,000.00")).toBe("5000000.00");
  });

  it("refuses a first group of four digits", () => {
    expect(refusal("1234,500.50")).toBe("invalid");
    expect(refusal("1234,500,000.50")).toBe("invalid");
  });
});

describe("an amount with the pt-BR thousands dot", () => {
  it("is read for every first digit", () => {
    expect(accepted("2.500,50")).toBe("2500.50");
    expect(accepted("9.999.999,99")).toBe("9999999.99");
  });

  it("refuses a first group of four digits", () => {
    expect(refusal("1234.500,50")).toBe("invalid");
    expect(refusal("1234.500.000")).toBe("invalid");
  });

  it("reads a single dot and three digits as thousands only after one to three digits", () => {
    expect(accepted("123.456")).toBe("123456.00");
    expect(refusal("1234.567")).toBe("too_many_decimals");
  });
});
