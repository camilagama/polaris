import {
  buildOfflineLeaseClaims,
  InvalidOfflineLeaseError,
} from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import {
  InvalidOfflineLeaseKeyError,
  verifyOfflineLease,
} from "../lib/offline-lease-token";
import type { WorkerBindings } from "./environment";
import {
  OfflineLeaseUnavailableError,
  offlineLeaseKeys,
  signLeaseClaims,
} from "./offline-lease-service";

const currentSecret = "c".repeat(40);
const previousSecret = "p".repeat(40);
const issuedAt = new Date("2026-10-14T12:00:00.000Z");

const claims = buildOfflineLeaseClaims({
  capabilities: ["catalog:read", "sale:create"],
  deviceId: "0199c2d0-0000-7000-8000-0000000000d1",
  epoch: 0,
  expiresAt: new Date("2026-10-17T12:00:00.000Z"),
  grantId: "0199c2d0-0000-7000-8000-0000000000a1",
  issuedAt,
  organizationId: "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0",
  userId: "0199c2d0-0000-7000-8000-0000000000b1",
});

function keysFor(bindings: Partial<WorkerBindings>) {
  return offlineLeaseKeys(bindings as WorkerBindings);
}

describe("OfflineLeaseUnavailableError", () => {
  it("is named and worded so a log line tells the lease is unavailable", () => {
    const error = new OfflineLeaseUnavailableError();

    expect(error.message).toBe("offline_lease_unavailable");
    expect(error.name).toBe("OfflineLeaseUnavailableError");
    expect(error).toBeInstanceOf(Error);
  });
});

describe("signLeaseClaims", () => {
  it("signs with the current key, not with the previous one kept for a rotation", async () => {
    const keys = keysFor({
      OFFLINE_LEASE_KEY_ID: "k2",
      OFFLINE_LEASE_PREVIOUS_KEY_ID: "k1",
      OFFLINE_LEASE_PREVIOUS_SECRET: previousSecret,
      OFFLINE_LEASE_SECRET: currentSecret,
    });

    const token = await signLeaseClaims(claims, keys);

    expect(token.startsWith("v1.k2.")).toBe(true);
    await expect(
      verifyOfflineLease(token, [keys.signing], issuedAt)
    ).resolves.toEqual(claims);
  });

  it("answers a key that cannot sign as the lease being unavailable, keeping the cause", async () => {
    const keys = keysFor({ OFFLINE_LEASE_SECRET: "too short" });

    const failure = await signLeaseClaims(claims, keys).then(
      () => undefined,
      (error: unknown) => error
    );

    expect(failure).toBeInstanceOf(OfflineLeaseUnavailableError);
    expect((failure as OfflineLeaseUnavailableError).cause).toBeInstanceOf(
      InvalidOfflineLeaseKeyError
    );
  });

  it("lets any other failure through as it came, not as a missing secret", async () => {
    const keys = keysFor({ OFFLINE_LEASE_SECRET: currentSecret });
    const malformed = { ...claims, caps: "not-a-list" } as never;

    await expect(signLeaseClaims(malformed, keys)).rejects.toBeInstanceOf(
      InvalidOfflineLeaseError
    );
  });
});
