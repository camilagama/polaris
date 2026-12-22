import { describe, expect, it } from "vitest";
import {
  buildOfflineLeaseClaims,
  isOfflineLeaseClaims,
  OfflineLeaseNotAvailableError,
  planOfflineLeaseWindow,
} from "./offline-lease";

const issuedAt = new Date("2026-10-14T12:00:00.000Z");

const claims = () =>
  buildOfflineLeaseClaims({
    capabilities: ["sale:create"],
    deviceId: "0198e5f0-0000-7000-8000-0000000000d1",
    epoch: 0,
    expiresAt: new Date(issuedAt.getTime() + 3_600_000),
    grantId: "0198e5f0-0000-7000-8000-0000000000a1",
    issuedAt,
    organizationId: "org-1",
    userId: "user-1",
  });

describe("the shape of the lease claims", () => {
  it("takes only a UUID as the device", () => {
    expect(isOfflineLeaseClaims({ ...claims(), dev: "not-a-uuid" })).toBe(
      false
    );
  });

  it("refuses an empty organization", () => {
    expect(isOfflineLeaseClaims({ ...claims(), org: "" })).toBe(false);
  });

  it("takes the issue and the expiry only as whole seconds", () => {
    const valid = claims();
    expect(isOfflineLeaseClaims(valid)).toBe(true);
    expect(isOfflineLeaseClaims({ ...valid, iat: valid.iat + 0.5 })).toBe(
      false
    );
    expect(isOfflineLeaseClaims({ ...valid, exp: valid.exp - 0.5 })).toBe(
      false
    );
    expect(isOfflineLeaseClaims({ ...valid, exp: String(valid.exp) })).toBe(
      false
    );
  });
});

describe("the lease window", () => {
  it("is not available when the end of the entitlement is not a date", () => {
    expect(() =>
      planOfflineLeaseWindow({
        entitlementEndsAt: new Date(Number.NaN),
        now: issuedAt,
      })
    ).toThrow(OfflineLeaseNotAvailableError);
  });
});
