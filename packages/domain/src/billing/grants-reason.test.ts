import { describe, expect, it } from "vitest";
import {
  InvalidEntitlementGrantError,
  MAX_GRANT_REASON_LENGTH,
  normalizeGrant,
} from "./grants";

const DAY = 86_400_000;
const now = new Date("2026-10-16T12:00:00.000Z");

const grantWith = (reason: string) =>
  normalizeGrant(
    {
      actor: "admin:junior",
      expiresAt: new Date(now.getTime() + 30 * DAY),
      key: "variants.active.max",
      reason,
      value: 200,
    },
    now
  );

describe("the length of the reason of a grant", () => {
  it("counts characters, not the units a character takes: an emoji is one", () => {
    const longest = "😀".repeat(MAX_GRANT_REASON_LENGTH);

    expect(grantWith(longest).reason).toBe(longest);
    expect(() => grantWith(`${longest}😀`)).toThrow(
      expect.objectContaining({
        code: "invalid_reason",
        name: InvalidEntitlementGrantError.name,
      })
    );
  });
});
