import { describe, expect, it } from "vitest";
import { limiterKey } from "./abuse-protection";
import { loginLockKey, normalizeLoginLockEmail } from "./login-lock-key";

const secret = "test-only-better-auth-secret-32-bytes";
const COMPOSED = "jos\u00e9@example.com";
const DECOMPOSED = "jose\u0301@example.com";

describe("the e-mail of the sign-in lock keeps the composed form of an accent", () => {
  it("normalizes a decomposed accent to the single composed code point", () => {
    expect(normalizeLoginLockEmail(DECOMPOSED)).toBe(COMPOSED);
    expect(normalizeLoginLockEmail(COMPOSED)).toBe(COMPOSED);
  });

  it("keys an accented e-mail by the HMAC of its composed form, whichever way it was typed", async () => {
    const scoped = await limiterKey(secret, "login-lock", COMPOSED);
    const expected = scoped.slice("login-lock".length + 1);

    expect(await loginLockKey(secret, DECOMPOSED)).toBe(expected);
    expect(await loginLockKey(secret, COMPOSED)).toBe(expected);
  });
});
