import { createHmac } from "node:crypto";
import {
  buildOfflineLeaseClaims,
  InvalidOfflineLeaseError,
  serializeOfflineLeaseClaims,
} from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import {
  InvalidOfflineLeaseKeyError,
  readUnverifiedOfflineLease,
  signOfflineLease,
  verifyOfflineLease,
} from "./offline-lease-token";

const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const now = new Date(issuedAt.getTime() + 1000);

const claims = buildOfflineLeaseClaims({
  capabilities: ["sale:create"],
  deviceId: "0198e5f0-0000-7000-8000-0000000000d1",
  epoch: 2,
  expiresAt: new Date(issuedAt.getTime() + 72 * 3_600_000),
  grantId: "0198e5f0-0000-7000-8000-0000000000a1",
  issuedAt,
  organizationId: "org-1",
  userId: "user-1",
});

const key = { id: "k1", secret: "a".repeat(32) };

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the lease to be rejected");
}

function withPart(token: string, index: number, value: string): string {
  const parts = token.split(".");
  parts[index] = value;
  return parts.join(".");
}

function tokenWithInvalidUtf8Subject(): string {
  const json = serializeOfflineLeaseClaims({ ...claims, sub: "user-X" });
  const bytes = Buffer.from(json);
  bytes[bytes.indexOf("X".charCodeAt(0))] = 0xff;
  return `v1.k1.${bytes.toString("base64url")}.${"s".repeat(43)}`;
}

describe("the key that signs an offline lease", () => {
  it("needs a secret of at least 32 bytes", async () => {
    await expect(
      signOfflineLease(claims, { id: "k1", secret: "a".repeat(31) })
    ).rejects.toBeInstanceOf(InvalidOfflineLeaseKeyError);
    await expect(
      signOfflineLease(claims, { id: "k1", secret: "a".repeat(32) })
    ).resolves.toEqual(expect.any(String));
  });

  it("counts the secret in bytes, not in characters", async () => {
    await expect(
      signOfflineLease(claims, { id: "k1", secret: "é".repeat(15) })
    ).rejects.toBeInstanceOf(InvalidOfflineLeaseKeyError);
    await expect(
      signOfflineLease(claims, { id: "k1", secret: "é".repeat(16) })
    ).resolves.toEqual(expect.any(String));
  });

  it("refuses an empty id and one with a dot, which would split the token", async () => {
    await expect(
      signOfflineLease(claims, { id: "", secret: key.secret })
    ).rejects.toBeInstanceOf(InvalidOfflineLeaseKeyError);
    await expect(
      signOfflineLease(claims, { id: "a.b", secret: key.secret })
    ).rejects.toBeInstanceOf(InvalidOfflineLeaseKeyError);
  });

  it("takes an id of up to 32 characters and no more", async () => {
    await expect(
      signOfflineLease(claims, { id: "k".repeat(33), secret: key.secret })
    ).rejects.toBeInstanceOf(InvalidOfflineLeaseKeyError);
    await expect(
      signOfflineLease(claims, { id: "k".repeat(32), secret: key.secret })
    ).resolves.toEqual(expect.any(String));
  });

  it("signs with HMAC-SHA256 over everything before the last dot", async () => {
    const token = await signOfflineLease(claims, key);
    const head = token.slice(0, token.lastIndexOf("."));

    expect(token.slice(token.lastIndexOf(".") + 1)).toBe(
      createHmac("sha256", key.secret).update(head).digest("base64url")
    );
  });
});

describe("a token whose parts are not base64url", () => {
  it("is refused as malformed when the signature is not", async () => {
    const token = await signOfflineLease(claims, key);

    const error = await rejection(
      verifyOfflineLease(withPart(token, 3, "!!!!"), [key], now)
    );

    expect((error as InvalidOfflineLeaseError).reason).toBe("malformed");
  });

  it("is refused as malformed when the payload is not", async () => {
    const token = await signOfflineLease(claims, key);

    const error = await rejection(
      verifyOfflineLease(withPart(token, 2, "!!!!"), [key], now)
    );

    expect((error as InvalidOfflineLeaseError).reason).toBe("malformed");
  });
});

describe("a payload that is not UTF-8", () => {
  it("is not read, even when everything else in the claims is valid", () => {
    expect(
      readUnverifiedOfflineLease(tokenWithInvalidUtf8Subject())
    ).toBeNull();
  });

  it("is refused as malformed, with the decoder's error as the cause", async () => {
    const error = await rejection(
      verifyOfflineLease(tokenWithInvalidUtf8Subject(), [key], now)
    );

    expect(error).toBeInstanceOf(InvalidOfflineLeaseError);
    expect((error as InvalidOfflineLeaseError).reason).toBe("malformed");
    expect((error as InvalidOfflineLeaseError).cause).toBeInstanceOf(TypeError);
  });
});
