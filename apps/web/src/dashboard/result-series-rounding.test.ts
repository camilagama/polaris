import { describe, expect, it } from "vitest";
import { axisMoney, moneyText } from "./result-series";

describe("axisMoney rounds to the nearest real", () => {
  it.each([
    [1250.4, "1.250"],
    [1250.6, "1.251"],
    [1999.5, "2.000"],
    [9998.7, "9.999"],
  ])("%s on the axis reads %s", (value, text) => {
    expect(axisMoney(value)).toBe(text);
  });

  it("rounds the thousands and millions to two decimals, not down", () => {
    expect(axisMoney(12_345)).toBe("12,35 mil");
    expect(axisMoney(1_234_500)).toBe("1,23 mi");
    expect(axisMoney(1_235_000)).toBe("1,24 mi");
  });
});

describe("moneyText rounds to the nearest cent", () => {
  it.each([
    [1.999, "R$ 2,00"],
    [12.996, "R$ 13,00"],
    [12.994, "R$ 12,99"],
    [0.996, "R$ 1,00"],
  ])("%s reads %s", (value, text) => {
    expect(moneyText(value)).toBe(text);
  });
});
