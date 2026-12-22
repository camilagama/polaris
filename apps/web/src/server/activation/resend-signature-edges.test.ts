import { describe, expect, it } from "vitest";
import {
  SVIX_TOLERANCE_SECONDS,
  svixKeyOf,
  verifySvixSignature,
} from "./resend-signature";

const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const ID = "msg_p5jXN8AQM9LWM0D4loKWxJek";
const TIMESTAMP = "1614265330";
const BODY = '{"test": 2432232314}';
const SIGNATURE = "g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";
const NOW_MS = Number(TIMESTAMP) * 1000;

const vectorKey = svixKeyOf(SECRET);
if (!vectorKey) {
  throw new Error("the vector's secret must be usable");
}
const key = vectorKey;

function verify(
  overrides: {
    key?: Uint8Array<ArrayBuffer>;
    nowMs?: number;
    signature?: string;
  } = {}
) {
  return verifySvixSignature({
    body: BODY,
    headers: {
      id: ID,
      signature: overrides.signature ?? `v1,${SIGNATURE}`,
      timestamp: TIMESTAMP,
    },
    key: overrides.key ?? key,
    nowMs: overrides.nowMs ?? NOW_MS,
  });
}

function secretOfBytes(count: number): string {
  return `whsec_${btoa("k".repeat(count))}`;
}

describe("the tolerance of the delivery's timestamp", () => {
  it("is five minutes, counted in whole seconds from the Worker's clock", async () => {
    expect(SVIX_TOLERANCE_SECONDS).toBe(300);
    expect(await verify({ nowMs: NOW_MS + 300_000 })).toBe(true);
    expect(await verify({ nowMs: NOW_MS - 300_000 })).toBe(true);
    expect(await verify({ nowMs: NOW_MS + 301_000 })).toBe(false);
    expect(await verify({ nowMs: NOW_MS - 301_000 })).toBe(false);
  });
});

describe("the length of the key of the webhook's secret", () => {
  it("refuses a key of 23 bytes and takes one of 24", () => {
    expect(svixKeyOf(secretOfBytes(23))).toBeNull();
    expect(svixKeyOf(secretOfBytes(24))?.byteLength).toBe(24);
  });
});

describe("a signature entry the provider's list cannot hold", () => {
  it("answers false, without throwing, to an entry that has a version and no value", async () => {
    await expect(verify({ signature: "v1" })).resolves.toBe(false);
  });

  it("still finds the valid entry that follows an entry with no value", async () => {
    await expect(verify({ signature: `v1 v1,${SIGNATURE}` })).resolves.toBe(
      true
    );
  });

  it("answers false, and never true, when the key cannot be imported", async () => {
    const emptyKey = new Uint8Array(0);

    await expect(verify({ key: emptyKey })).resolves.toBe(false);
  });
});

describe("the base64 of the secret and of the signature", () => {
  it("takes the secret only with its padding: a key of 25 bytes copied without the trailing = is refused", () => {
    const padded = btoa("k".repeat(25));

    expect(padded.endsWith("==")).toBe(true);
    expect(svixKeyOf(`whsec_${padded}`)?.byteLength).toBe(25);
    expect(svixKeyOf(`whsec_${padded.replaceAll("=", "")}`)).toBeNull();
  });

  it("refuses a signature whose padding was stripped, though the bytes are the right ones", async () => {
    expect(SIGNATURE.endsWith("=")).toBe(true);

    await expect(
      verify({ signature: `v1,${SIGNATURE.replaceAll("=", "")}` })
    ).resolves.toBe(false);
  });
});
