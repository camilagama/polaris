import { describe, expect, it } from "vitest";
import { formatBrlAmount, formatBrlCents } from "./format";

describe("formatBrlAmount keeps the zeros that sit inside the fraction", () => {
  it.each([
    ["1.05", "R$ 1,05"],
    ["1.005", "R$ 1,005"],
    ["1.0050", "R$ 1,005"],
    ["10.200", "R$ 10,20"],
    ["7.5", "R$ 7,50"],
    ["7.500", "R$ 7,50"],
  ])("writes %j as %j", (value, expected) => {
    expect(formatBrlAmount(value)).toBe(expected);
  });
});

describe("a text without digits in the whole part is not an amount", () => {
  it.each(["", "-", ".5", "-.5", "R$"])(
    "gives %j back as it came, in both formatters",
    (value) => {
      expect(formatBrlAmount(value)).toBe(value);
      expect(formatBrlCents(value)).toBe(value);
    }
  );
});
