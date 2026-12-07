import {
  buildOfflineLeaseClaims,
  serializeOfflineLeaseClaims,
} from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { readUnverifiedOfflineLease } from "./offline-lease-token";

const claims = buildOfflineLeaseClaims({
  capabilities: ["product:create"],
  deviceId: "0199c2d0-0000-7000-8000-0000000000d1",
  epoch: 0,
  expiresAt: new Date("2026-10-15T12:00:00.000Z"),
  grantId: "0199c2d0-0000-7000-8000-000000000900",
  issuedAt: new Date("2026-10-14T12:00:00.000Z"),
  organizationId: "org-1",
  userId: "user-1",
});

/** A token (signature not checked by the reader) with exactly `length` characters, the claims padded with spaces. */
function tokenOfLength(length: number): string {
  const json = serializeOfflineLeaseClaims(claims);
  for (let spaces = 0; spaces < 8000; spaces += 1) {
    const payload = Buffer.from(json + " ".repeat(spaces)).toString(
      "base64url"
    );
    const token = `v1.k1.${payload}.${"s".repeat(43)}`;
    if (token.length === length) {
      return token;
    }
  }
  throw new Error("no padding gives that length");
}

describe("the longest token of an offline lease that is read", () => {
  it("is read at 4096 characters and refused at 4097", () => {
    expect(readUnverifiedOfflineLease(tokenOfLength(4096))).toEqual(claims);
    expect(readUnverifiedOfflineLease(tokenOfLength(4097))).toBeNull();
  });
});
