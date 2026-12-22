import { beforeAll, describe, expect, it } from "vitest";
import {
  type AccessKey,
  createAccessKeyStore,
  verifyAccessJwt,
} from "./access-jwt";

const issuer = "https://polaris.cloudflareaccess.com";
const audience = "a".repeat(64);
const config = { audience, issuer };
const now = new Date("2026-10-16T12:00:00.000Z");
const seconds = Math.floor(now.getTime() / 1000);
const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array | string): string {
  const data = typeof bytes === "string" ? encoder.encode(bytes) : bytes;
  return btoa(String.fromCharCode(...data))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

let jwk: AccessKey;
let privateKey: CryptoKey;

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    {
      hash: "SHA-256",
      modulusLength: 2048,
      name: "RSASSA-PKCS1-v1_5",
      publicExponent: new Uint8Array([1, 0, 1]),
    },
    true,
    ["sign", "verify"]
  );
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk = { e: exported.e ?? "", kid: "key-1", kty: "RSA", n: exported.n ?? "" };
  ({ privateKey } = pair);
});

const validPayload = () => ({
  aud: [audience],
  exp: seconds + 600,
  iat: seconds - 10,
  iss: issuer,
  sub: "subject-1",
  type: "app",
});

/** Signs the payload text as written, so a number too large for JSON.stringify can be sent. */
async function signText(payload: string): Promise<string> {
  const header = base64Url(JSON.stringify({ alg: "RS256", kid: jwk.kid }));
  const input = `${header}.${base64Url(payload)}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    encoder.encode(input)
  );
  return `${input}.${base64Url(new Uint8Array(signature))}`;
}

const verify = async (claims: Record<string, unknown>) =>
  verifyAccessJwt(
    await signText(JSON.stringify({ ...validPayload(), ...claims })),
    config,
    [jwk],
    now
  );

describe("limits of an Access token", () => {
  it("refuses a validly signed token longer than 8192 characters", async () => {
    await expect(verify({ padding: "x".repeat(8192) })).rejects.toMatchObject({
      code: "malformed",
    });
  });

  it("takes a subject of 512 characters, the longest it accepts", async () => {
    const sub = "s".repeat(512);
    await expect(verify({ sub })).resolves.toMatchObject({ subject: sub });
  });

  it("is expired from the thirtieth second after its end", async () => {
    await expect(verify({ exp: seconds - 29 })).resolves.toBeDefined();
    await expect(verify({ exp: seconds - 30 })).rejects.toMatchObject({
      code: "expired",
    });
  });

  it("takes a start exactly thirty seconds ahead of this clock", async () => {
    await expect(
      verify({ iat: seconds + 30, nbf: seconds + 30 })
    ).resolves.toBeDefined();
  });

  it("refuses a not-before that is not a number", async () => {
    await expect(verify({ nbf: "soon" })).rejects.toMatchObject({
      code: "bad_claims",
    });
  });

  it("refuses an end too large to be a number", async () => {
    const payload = JSON.stringify(validPayload()).replace(
      `"exp":${seconds + 600}`,
      '"exp":1e400'
    );
    await expect(
      verifyAccessJwt(await signText(payload), config, [jwk], now)
    ).rejects.toMatchObject({ code: "bad_claims" });
  });
});

describe("the downloaded key list", () => {
  const teamDomain = "polaris.cloudflareaccess.com";

  it("is unavailable when it has no RSA key", async () => {
    const store = createAccessKeyStore({
      fetchKeys: () => Promise.resolve({ keys: [{ ...jwk, kty: "EC" }] }),
      teamDomain,
    });
    await expect(store.keys()).rejects.toThrow("access_keys_unavailable");
  });

  it("is downloaded once for a burst of requests before any key is cached", async () => {
    let downloads = 0;
    const store = createAccessKeyStore({
      fetchKeys: () => {
        downloads += 1;
        return Promise.resolve({ keys: [jwk] });
      },
      teamDomain,
    });
    await Promise.all([store.keys(), store.keys(), store.keys()]);
    expect(downloads).toBe(1);
  });
});
