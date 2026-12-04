import { describe, expect, it } from "vitest";
import {
  InvalidMoneyError,
  MAX_MONEY_INTEGER_DIGITS,
  Money,
  MoneyLimitError,
} from "./money";

const atCeiling = "9".repeat(MAX_MONEY_INTEGER_DIGITS);
const aboveCeiling = "1".repeat(MAX_MONEY_INTEGER_DIGITS + 1);

describe("Money whole-digit ceiling", () => {
  it("is 18 digits", () => {
    expect(MAX_MONEY_INTEGER_DIGITS).toBe(18);
  });

  it("accepts exactly the ceiling", () => {
    expect(Money.from(atCeiling).minorUnits).toBe(BigInt(`${atCeiling}00`));
    expect(Money.from(`${atCeiling}.99`).minorUnits).toBe(
      BigInt(`${atCeiling}99`)
    );
    expect(Money.from(`-${atCeiling}.99`).minorUnits).toBe(
      -BigInt(`${atCeiling}99`)
    );
  });

  it("refuses one digit above the ceiling with the limit error", () => {
    expect(() => Money.from(aboveCeiling)).toThrow(MoneyLimitError);
    expect(() => Money.from(`${aboveCeiling}.00`)).toThrow(MoneyLimitError);
    expect(() => Money.from(`-${aboveCeiling}`)).toThrow(MoneyLimitError);
    expect(() =>
      Money.from(`1${"0".repeat(MAX_MONEY_INTEGER_DIGITS)}`)
    ).toThrow(MoneyLimitError);
  });

  it("does not count leading zeros", () => {
    expect(Money.from(`${"0".repeat(40)}${atCeiling}`).minorUnits).toBe(
      BigInt(`${atCeiling}00`)
    );
    expect(Money.from(`000${atCeiling}.50`).minorUnits).toBe(
      BigInt(`${atCeiling}50`)
    );
    expect(Money.from("0".repeat(60)).minorUnits).toBe(0n);
    expect(Money.from(`${"0".repeat(30)}12.34`).minorUnits).toBe(1234n);
  });

  it("counts the digits left after the leading zeros", () => {
    expect(() => Money.from(`${"0".repeat(30)}${aboveCeiling}`)).toThrow(
      MoneyLimitError
    );
  });

  it("checks the whole part before the fraction scale", () => {
    expect(() => Money.from(`${aboveCeiling}.999`)).toThrow(MoneyLimitError);
    expect(() => Money.from(`${atCeiling}.999`)).toThrow(InvalidMoneyError);
    expect(() => Money.from(`${"0".repeat(30)}${aboveCeiling}.999`)).toThrow(
      MoneyLimitError
    );
  });
});
