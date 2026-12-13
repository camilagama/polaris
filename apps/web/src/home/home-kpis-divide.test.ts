import { divideHalfUp } from "@polaris/domain/economics/period-summary";
import { describe, expect, it } from "vitest";
import { ticketHelp } from "./home-kpis";

describe("divideHalfUp", () => {
  it.each([
    [5n, 2n, 3n],
    [4n, 2n, 2n],
    [1n, 2n, 1n],
    [1n, 3n, 0n],
    [2n, 3n, 1n],
    [0n, 5n, 0n],
    [7n, 1n, 7n],
    [3n, 2n, 2n],
    [7n, 2n, 4n],
    [5n, 10n, 1n],
    [15n, 10n, 2n],
    [25n, 10n, 3n],
  ])("rounds %s / %s to %s", (numerator, denominator, expected) => {
    expect(divideHalfUp(numerator, denominator)).toBe(expected);
  });

  it.each([
    [-5n, 2n, -3n],
    [-1n, 2n, -1n],
    [-1n, 3n, 0n],
    [-2n, 3n, -1n],
    [-4n, 2n, -2n],
    [-7n, 1n, -7n],
  ])(
    "rounds the negative %s / %s to %s, ties away from zero",
    (numerator, denominator, expected) => {
      expect(divideHalfUp(numerator, denominator)).toBe(expected);
    }
  );

  it("sends every tie away from zero, not to the even neighbour", () => {
    expect(divideHalfUp(1n, 2n)).toBe(1n);
    expect(divideHalfUp(5n, 2n)).toBe(3n);
    expect(divideHalfUp(-1n, 2n)).toBe(-1n);
    expect(divideHalfUp(-5n, 2n)).toBe(-3n);
  });

  it("is symmetric: the negative numerator gives the negated result", () => {
    for (let numerator = 1n; numerator <= 40n; numerator += 1n) {
      for (const denominator of [1n, 2n, 3n, 7n, 10n]) {
        expect(divideHalfUp(-numerator, denominator)).toBe(
          -divideHalfUp(numerator, denominator)
        );
      }
    }
  });

  it("does not lose a cent above Number.MAX_SAFE_INTEGER", () => {
    const big = BigInt(Number.MAX_SAFE_INTEGER) * 1000n;
    expect(divideHalfUp(big, 1n)).toBe(big);
    expect(divideHalfUp(big * 2n + 1n, 2n)).toBe(big + 1n);
    expect(divideHalfUp(big * 2n - 1n, 2n)).toBe(big);
    expect(divideHalfUp(-(big * 2n + 1n), 2n)).toBe(-(big + 1n));
    expect(divideHalfUp(big * 3n + 1n, 3n)).toBe(big);
    expect(divideHalfUp(big * 3n + 2n, 3n)).toBe(big + 1n);
  });
});

describe("ticketHelp", () => {
  it("says only what the ticket is when there is nothing to compare with", () => {
    expect(ticketHelp("1 a 23/10", null)).toBe(
      "Vendas líquidas divididas pelo número de vendas, de 1 a 23/10."
    );
  });

  it("adds what it is compared with", () => {
    expect(ticketHelp("1 a 23/10", "1 a 23/09")).toBe(
      "Vendas líquidas divididas pelo número de vendas, de 1 a 23/10. Compara com 1 a 23/09."
    );
  });
});
