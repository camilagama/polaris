import { describe, expect, it } from "vitest";
import {
  type GrantRequest,
  InvalidEntitlementGrantError,
  isValidGrantActor,
  MAX_GRANT_ACTOR_LENGTH,
  MAX_GRANT_DAYS,
  MAX_GRANT_LIMIT,
  MAX_GRANT_REASON_LENGTH,
  MIN_GRANT_SECONDS,
  normalizeGrant,
} from "./grants";

const DAY = 86_400_000;
const now = new Date("2026-10-16T12:00:00.000Z");
const days = (count: number) => new Date(now.getTime() + count * DAY);

const request = (overrides: Partial<GrantRequest> = {}): GrantRequest => ({
  actor: "admin:junior",
  expiresAt: days(30),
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

describe("the shortest and the longest who and why of a grant", () => {
  it("takes an actor of one character and one of the longest size, and refuses one more", () => {
    const longest = "a".repeat(MAX_GRANT_ACTOR_LENGTH);

    expect(isValidGrantActor("a")).toBe(true);
    expect(isValidGrantActor(longest)).toBe(true);
    expect(isValidGrantActor(`${longest}a`)).toBe(false);
    expect(normalizeGrant(request({ actor: "a" }), now).actor).toBe("a");
    expect(normalizeGrant(request({ actor: longest }), now).actor).toBe(
      longest
    );
    expect(refusedWith({ actor: `${longest}a` })).toBe("invalid_actor");
  });

  it("trims the actor before it checks it and stores it trimmed", () => {
    expect(isValidGrantActor("  admin:junior  ")).toBe(true);
    expect(
      normalizeGrant(request({ actor: "  admin:junior  " }), now).actor
    ).toBe("admin:junior");
  });

  it("takes a reason of one character and one of the longest size, and refuses one more", () => {
    const longest = "x".repeat(MAX_GRANT_REASON_LENGTH);

    expect(normalizeGrant(request({ reason: "x" }), now).reason).toBe("x");
    expect(normalizeGrant(request({ reason: longest }), now).reason).toBe(
      longest
    );
    expect(refusedWith({ reason: `${longest}x` })).toBe("invalid_reason");
  });

  it("counts the reason by code points, so emoji at the longest size fit and one more is refused", () => {
    const longest = "😀".repeat(MAX_GRANT_REASON_LENGTH);

    expect(longest.length).toBeGreaterThan(MAX_GRANT_REASON_LENGTH);
    expect(normalizeGrant(request({ reason: longest }), now).reason).toBe(
      longest
    );
    expect(refusedWith({ reason: `${longest}😀` })).toBe("invalid_reason");
  });

  it("trims the reason before it checks it and stores it trimmed", () => {
    const longest = "x".repeat(MAX_GRANT_REASON_LENGTH);

    expect(
      normalizeGrant(request({ reason: "  Parceria  " }), now).reason
    ).toBe("Parceria");
    expect(
      normalizeGrant(request({ reason: `  ${longest}  ` }), now).reason
    ).toBe(longest);
    expect(refusedWith({ reason: "   " })).toBe("invalid_reason");
    expect(refusedWith({ reason: "" })).toBe("invalid_reason");
  });

  it("refuses a reason with a NUL character wherever it sits, and takes the same text without it", () => {
    const nul = String.fromCharCode(0);

    expect(normalizeGrant(request({ reason: "Parceria X" }), now).reason).toBe(
      "Parceria X"
    );
    expect(refusedWith({ reason: `Parceria${nul}X` })).toBe("invalid_reason");
    expect(refusedWith({ reason: `${nul}Parceria` })).toBe("invalid_reason");
    expect(refusedWith({ reason: `Parceria${nul}` })).toBe("invalid_reason");
    expect(refusedWith({ reason: nul })).toBe("invalid_reason");
  });
});

describe("the edges of when a grant counts", () => {
  it("refuses a grant that ended exactly now, even though it began before", () => {
    expect(refusedWith({ expiresAt: now, startsAt: days(-1) })).toBe(
      "invalid_period"
    );
    expect(
      normalizeGrant(
        request({ expiresAt: new Date(now.getTime() + 1), startsAt: days(-1) }),
        now
      ).expiresAt
    ).toEqual(new Date(now.getTime() + 1));
  });

  it("takes a grant of exactly the shortest time, and refuses one millisecond less", () => {
    const shortest = new Date(now.getTime() + MIN_GRANT_SECONDS * 1000);

    expect(
      normalizeGrant(request({ expiresAt: shortest }), now).expiresAt
    ).toEqual(shortest);
    expect(refusedWith({ expiresAt: new Date(shortest.getTime() - 1) })).toBe(
      "invalid_period"
    );
  });

  it("takes a grant that starts exactly the longest time from now, and refuses one millisecond later", () => {
    const startsAt = days(MAX_GRANT_DAYS);

    expect(
      normalizeGrant(
        request({ expiresAt: days(MAX_GRANT_DAYS + 1), startsAt }),
        now
      ).startsAt
    ).toEqual(startsAt);
    expect(
      refusedWith({
        expiresAt: days(MAX_GRANT_DAYS + 1),
        startsAt: new Date(startsAt.getTime() + 1),
      })
    ).toBe("invalid_period");
  });

  it("takes a grant that lasts exactly the longest time, and refuses one millisecond more", () => {
    const longest = days(MAX_GRANT_DAYS);

    expect(
      normalizeGrant(request({ expiresAt: longest }), now).expiresAt
    ).toEqual(longest);
    expect(refusedWith({ expiresAt: new Date(longest.getTime() + 1) })).toBe(
      "grant_too_long"
    );
  });

  it("measures the longest time from when the grant starts, not from now", () => {
    const startsAt = days(10);
    const longest = days(10 + MAX_GRANT_DAYS);

    expect(
      normalizeGrant(request({ expiresAt: longest, startsAt }), now).expiresAt
    ).toEqual(longest);
    expect(
      refusedWith({
        expiresAt: new Date(longest.getTime() + 1),
        startsAt,
      })
    ).toBe("grant_too_long");
  });

  it("takes a limit of one", () => {
    expect(normalizeGrant(request({ value: 1 }), now).limitValue).toBe(1);
  });

  it("takes a limit of exactly the largest, and refuses one more", () => {
    expect(
      normalizeGrant(request({ value: MAX_GRANT_LIMIT }), now).limitValue
    ).toBe(MAX_GRANT_LIMIT);
    expect(refusedWith({ value: MAX_GRANT_LIMIT + 1 })).toBe("invalid_value");
  });
});
