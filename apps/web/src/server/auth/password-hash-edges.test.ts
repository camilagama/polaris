import { describe, expect, it, vi } from "vitest";
import {
  constantTimeEqual,
  createPasswordHasher,
  PASSWORD_HASH_PREFIX,
  passwordKey,
} from "./password-hash";
import { testPasswordPepper } from "./password-hash-test-support";

const DIGEST = "a".repeat(53);

function storeThatEchoes() {
  const crypt = vi.fn((_key: string, stored: string) =>
    Promise.resolve(stored)
  );
  const hash = vi.fn((_key: string) => Promise.resolve(`$2a$11$${DIGEST}`));
  return { crypt, hash };
}

async function verifyStored(stored: string) {
  const store = storeThatEchoes();
  const hasher = createPasswordHasher({ pepper: testPasswordPepper, store });
  const matches = await hasher.verify({
    hash: `${PASSWORD_HASH_PREFIX}${stored}`,
    password: "Uma senha 2026",
  });
  return { matches, store };
}

describe("which stored hashes reach the database", () => {
  it.each(["10", "11", "12", "13", "14"])(
    "checks a bcrypt of cost %s",
    async (cost) => {
      const { matches, store } = await verifyStored(`$2a$${cost}$${DIGEST}`);
      expect(store.crypt).toHaveBeenCalledTimes(1);
      expect(matches).toBe(true);
    }
  );

  it.each([
    ["cost 09", `$2a$09$${DIGEST}`],
    ["cost 15", `$2a$15$${DIGEST}`],
    ["a prefix before the bcrypt", `x$2a$11$${DIGEST}`],
    ["a suffix after the bcrypt", `$2a$11$${DIGEST}x`],
    ["a body of 52 characters", `$2a$11$${DIGEST.slice(1)}`],
    ["a character outside the bcrypt alphabet", `$2a$11$${DIGEST.slice(1)}+`],
    ["the 2b variant", `$2b$11$${DIGEST}`],
  ])("never asks the database about %s", async (_name, stored) => {
    const { matches, store } = await verifyStored(stored);
    expect(matches).toBe(false);
    expect(store.crypt).not.toHaveBeenCalled();
    expect(store.hash).toHaveBeenCalledTimes(1);
  });
});

describe("the pepper that makes the key", () => {
  it("is the one the bindings give without the blanks around it", async () => {
    expect(
      await passwordKey(`  ${testPasswordPepper}\n`, "Uma senha 2026")
    ).toBe(await passwordKey(testPasswordPepper, "Uma senha 2026"));
  });
});

describe("the comparison of two hashes", () => {
  it.each([
    ["a prefix of the other", "ab", "abc"],
    ["longer than the other", "abc", "ab"],
    ["different in the last character only", "abc", "abd"],
    ["different in the first character only", "abc", "xbc"],
    ["different in the middle only", "abc", "axc"],
    ["empty against a character", "", "a"],
  ])("tells apart a string that is %s", (_name, a, b) => {
    expect(constantTimeEqual(a, b)).toBe(false);
  });

  it("recognises equal strings, empty included", () => {
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("", "")).toBe(true);
  });
});
