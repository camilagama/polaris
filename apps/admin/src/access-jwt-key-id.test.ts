import { describe, expect, it, vi } from "vitest";
import { createAccessKeyStore, unverifiedKeyId } from "./access-jwt";

const published = {
  keys: [{ e: "AQAB", kid: "key-1", kty: "RSA", n: "modulus" }],
};

const tokenWith = (kid: unknown) =>
  `${btoa(JSON.stringify({ alg: "RS256", kid }))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "")}.payload.signature`;

/** A store that already holds the keys, at a time when an unknown key ID may download them again. */
async function primedStore() {
  let clock = 0;
  const fetchKeys = vi.fn(() => Promise.resolve(published));
  const store = createAccessKeyStore({
    fetchKeys,
    now: () => clock,
    teamDomain: "polaris.cloudflareaccess.com",
  });
  await store.keys("key-1");
  clock = 61_000;
  return { fetchKeys, store };
}

describe("a key ID that is not text", () => {
  it.each([
    ["a number", 42],
    ["zero", 0],
    ["an object", { id: "key-1" }],
    ["a list", ["key-2"]],
    ["a boolean", true],
    ["null", null],
  ])(
    "is no key ID when it is %s, and downloads nothing",
    async (_name, kid) => {
      const { fetchKeys, store } = await primedStore();

      const read = unverifiedKeyId(tokenWith(kid));
      await store.keys(read);

      expect(read).toBeUndefined();
      expect(fetchKeys).toHaveBeenCalledOnce();
    }
  );

  it("differs from an unknown ID in text, which downloads the keys again", async () => {
    const { fetchKeys, store } = await primedStore();

    await store.keys(unverifiedKeyId(tokenWith("key-2")));

    expect(fetchKeys).toHaveBeenCalledTimes(2);
  });
});
