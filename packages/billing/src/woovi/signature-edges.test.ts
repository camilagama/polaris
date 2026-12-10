import { beforeAll, describe, expect, it } from "vitest";
import {
  MAX_WOOVI_WEBHOOK_BYTES,
  wooviPublicKeys,
  wooviSignatureMatches,
} from "./signature";
import { generateSigningKey } from "./test-fixtures";

type Signer = Awaited<ReturnType<typeof generateSigningKey>>;

let signer: Signer;

beforeAll(async () => {
  signer = await generateSigningKey(1024);
});

async function matches(
  body: string,
  signature: string | null
): Promise<boolean> {
  return await wooviSignatureMatches(
    body,
    signature,
    await wooviPublicKeys(signer.publicKey)
  );
}

describe("the edges of the Woovi webhook signature check", () => {
  it("accepts a body of exactly 64 KiB and refuses one byte more", async () => {
    const overhead = new TextEncoder().encode(
      JSON.stringify({ filler: "" })
    ).byteLength;
    const exact = JSON.stringify({
      filler: "a".repeat(MAX_WOOVI_WEBHOOK_BYTES - overhead),
    });
    const above = JSON.stringify({
      filler: "a".repeat(MAX_WOOVI_WEBHOOK_BYTES - overhead + 1),
    });
    expect(new TextEncoder().encode(exact).byteLength).toBe(
      MAX_WOOVI_WEBHOOK_BYTES
    );
    expect(new TextEncoder().encode(above).byteLength).toBe(
      MAX_WOOVI_WEBHOOK_BYTES + 1
    );
    expect(await matches(exact, await signer.sign(exact))).toBe(true);
    expect(await matches(above, await signer.sign(above))).toBe(false);
  });

  it("refuses a valid signature whose base64 padding was cut off", async () => {
    const body = JSON.stringify({ event: "PIX_AUTOMATIC_APPROVED" });
    const signature = await signer.sign(body);
    expect(signature.endsWith("=")).toBe(true);
    expect(await matches(body, signature)).toBe(true);
    expect(
      await matches(body, signature.slice(0, signature.indexOf("=")))
    ).toBe(false);
  });

  it("ignores an empty entry after the key, as in a trailing comma", async () => {
    const body = JSON.stringify({ event: "PIX_AUTOMATIC_APPROVED" });
    const keys = await wooviPublicKeys(`${signer.publicKey},`);
    expect(keys).toHaveLength(1);
    expect(
      await wooviSignatureMatches(body, await signer.sign(body), keys)
    ).toBe(true);
  });

  it("imports the pinned key for verifying only, never extractable", async () => {
    const [key] = await wooviPublicKeys(signer.publicKey);
    expect(key?.extractable).toBe(false);
    expect(key?.usages).toEqual(["verify"]);
  });
});
