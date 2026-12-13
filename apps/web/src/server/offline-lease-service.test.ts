import { describe, expect, it } from "vitest";
import type { WorkerBindings } from "./environment";
import {
  OfflineLeaseUnavailableError,
  offlineLeaseKeys,
} from "./offline-lease-service";

const currentSecret = "c".repeat(40);
const previousSecret = "p".repeat(40);

function keysFor(bindings: Partial<WorkerBindings>) {
  return offlineLeaseKeys(bindings as WorkerBindings);
}

describe("offlineLeaseKeys", () => {
  it("fails closed without the lease secret", () => {
    expect(() => keysFor({})).toThrow(OfflineLeaseUnavailableError);
    expect(() => keysFor({ OFFLINE_LEASE_SECRET: "" })).toThrow(
      OfflineLeaseUnavailableError
    );
  });

  it("signs and verifies with the default key id when only the secret is set", () => {
    const keys = keysFor({ OFFLINE_LEASE_SECRET: currentSecret });

    expect(keys.signing).toEqual({ id: "k1", secret: currentSecret });
    expect(keys.verification).toEqual([keys.signing]);
  });

  it("treats an empty key id as the default", () => {
    const keys = keysFor({
      OFFLINE_LEASE_KEY_ID: "",
      OFFLINE_LEASE_SECRET: currentSecret,
    });

    expect(keys.signing.id).toBe("k1");
    expect(keys.verification).toEqual([keys.signing]);
  });

  it("keeps the previous key verifiable, after the current one, during a rotation", () => {
    const keys = keysFor({
      OFFLINE_LEASE_KEY_ID: "k2",
      OFFLINE_LEASE_PREVIOUS_KEY_ID: "k1",
      OFFLINE_LEASE_PREVIOUS_SECRET: previousSecret,
      OFFLINE_LEASE_SECRET: currentSecret,
    });

    expect(keys.signing).toEqual({ id: "k2", secret: currentSecret });
    expect(keys.verification).toEqual([
      { id: "k2", secret: currentSecret },
      { id: "k1", secret: previousSecret },
    ]);
  });

  it("ignores a leftover previous key id when there is no previous secret", () => {
    const keys = keysFor({
      OFFLINE_LEASE_KEY_ID: "k2",
      OFFLINE_LEASE_PREVIOUS_KEY_ID: "k1",
      OFFLINE_LEASE_SECRET: currentSecret,
    });

    expect(keys.signing).toEqual({ id: "k2", secret: currentSecret });
    expect(keys.verification).toEqual([keys.signing]);
  });

  it("fails closed when the previous secret has no key id", () => {
    expect(() =>
      keysFor({
        OFFLINE_LEASE_KEY_ID: "k2",
        OFFLINE_LEASE_PREVIOUS_SECRET: previousSecret,
        OFFLINE_LEASE_SECRET: currentSecret,
      })
    ).toThrow(OfflineLeaseUnavailableError);
  });

  it("fails closed when the previous key reuses the id of the current one", () => {
    expect(() =>
      keysFor({
        OFFLINE_LEASE_PREVIOUS_KEY_ID: "k1",
        OFFLINE_LEASE_PREVIOUS_SECRET: previousSecret,
        OFFLINE_LEASE_SECRET: currentSecret,
      })
    ).toThrow(OfflineLeaseUnavailableError);
  });
});
