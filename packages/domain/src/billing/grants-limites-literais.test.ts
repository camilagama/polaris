import { describe, expect, it } from "vitest";
import {
  type GrantRequest,
  InvalidEntitlementGrantError,
  normalizeGrant,
} from "./grants";

const DAY = 86_400_000;
const now = new Date("2026-10-16T12:00:00.000Z");

const request = (overrides: Partial<GrantRequest> = {}): GrantRequest => ({
  actor: "admin:junior",
  expiresAt: new Date(now.getTime() + 30 * DAY),
  key: "variants.active.max",
  reason: "Parceria com a loja X",
  value: 200,
  ...overrides,
});

const refusedWith = (overrides: Partial<GrantRequest>) => {
  try {
    normalizeGrant(request(overrides), now);
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(InvalidEntitlementGrantError);
    return (error as InvalidEntitlementGrantError).code;
  }
  throw new Error("expected the grant to be refused");
};

describe("the bounds of a grant, written as numbers", () => {
  it("lasts 366 days at most: the 366th day is taken and one millisecond more is not", () => {
    const longest = new Date(now.getTime() + 366 * DAY);

    expect(
      normalizeGrant(request({ expiresAt: longest }), now).expiresAt
    ).toEqual(longest);
    expect(refusedWith({ expiresAt: new Date(longest.getTime() + 1) })).toBe(
      "grant_too_long"
    );
  });

  it("sets a limit of 100000 at most: 100000 is taken and 100001 is not", () => {
    expect(normalizeGrant(request({ value: 100_000 }), now).limitValue).toBe(
      100_000
    );
    expect(refusedWith({ value: 100_001 })).toBe("invalid_value");
  });

  it("refuses a start that is not a date, even when the end is a good one", () => {
    expect(refusedWith({ startsAt: new Date(Number.NaN) })).toBe(
      "invalid_period"
    );
  });
});
