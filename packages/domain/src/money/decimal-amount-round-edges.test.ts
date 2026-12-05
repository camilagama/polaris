import { describe, expect, it } from "vitest";
import {
  DecimalAmount,
  DecimalAmountScaleError,
  MAX_DECIMAL_AMOUNT_SCALE,
} from "./money";

describe("rounding a decimal amount, at the smallest and the largest scale", () => {
  it("rounds to a whole number, half away from zero", () => {
    expect(DecimalAmount.from("12.5").roundToScale(0).toString()).toBe("13");
    expect(DecimalAmount.from("12.4").roundToScale(0).toString()).toBe("12");
    expect(DecimalAmount.from("-12.5").roundToScale(0).toString()).toBe("-13");
    expect(DecimalAmount.from("0.4").roundToScale(0).toString()).toBe("0");
  });

  it("keeps an amount asked to round to the largest scale there is, and refuses one more", () => {
    expect(MAX_DECIMAL_AMOUNT_SCALE).toBe(10);
    const amount = DecimalAmount.from("0.1234567891");
    expect(amount.roundToScale(MAX_DECIMAL_AMOUNT_SCALE).toString()).toBe(
      "0.1234567891"
    );
    expect(() => amount.roundToScale(MAX_DECIMAL_AMOUNT_SCALE + 1)).toThrow(
      DecimalAmountScaleError
    );
  });

  it("refuses a scale that is negative or not a whole number", () => {
    const amount = DecimalAmount.from("1.5");
    expect(() => amount.roundToScale(-1)).toThrow(DecimalAmountScaleError);
    expect(() => amount.roundToScale(0.5)).toThrow(DecimalAmountScaleError);
  });

  it("writes a whole amount, rounded or not, without a fraction and with its sign", () => {
    expect(DecimalAmount.from("5").toString()).toBe("5");
    expect(DecimalAmount.from("-5").toString()).toBe("-5");
    expect(DecimalAmount.from("0").toString()).toBe("0");
    expect(DecimalAmount.from("-0.4").roundToScale(0).toString()).toBe("0");
  });
});
