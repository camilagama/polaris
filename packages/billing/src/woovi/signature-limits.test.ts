import { beforeAll, describe, expect, it } from "vitest";
import { wooviPublicKeys, wooviSignatureMatches } from "./signature";
import { generateSigningKey } from "./test-fixtures";

const SIXTY_FOUR_KIB = 65_536;
const encoder = new TextEncoder();

let signer: Awaited<ReturnType<typeof generateSigningKey>>;

beforeAll(async () => {
  signer = await generateSigningKey(1024);
});

async function matchesWithBytes(bytes: number): Promise<boolean> {
  const body = "a".repeat(bytes);
  expect(encoder.encode(body).byteLength).toBe(bytes);
  return await wooviSignatureMatches(
    body,
    await signer.sign(body),
    await wooviPublicKeys(signer.publicKey)
  );
}

describe("the size of the body whose signature is checked", () => {
  it("is 65536 bytes: that many pass and one more does not", async () => {
    expect(await matchesWithBytes(SIXTY_FOUR_KIB)).toBe(true);
    expect(await matchesWithBytes(SIXTY_FOUR_KIB + 1)).toBe(false);
  });
});
