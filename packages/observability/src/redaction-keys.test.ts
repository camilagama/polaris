import { describe, expect, it } from "vitest";
import { redact } from "./redaction";

/**
 * Key names that say what they hold, under a value no pattern would catch: the
 * name alone has to mask it.
 */
describe("a key that names a secret", () => {
  it.each([
    "accessKey",
    "accessKeyId",
    "assertion",
    "credentials",
    "encryptionKey",
    "jwt",
    "passphrase",
    "pwd",
    "signingKey",
  ])("%s is masked", (key) => {
    expect(redact({ [key]: "x1" })[key]).toBe("[REDACTED:secret]");
  });
});

describe("a key that names personal data", () => {
  it.each([
    ["emailValue", "email"],
    ["payeremail", "email"],
    ["endereco", "person"],
    ["fone", "phone"],
    ["mobile", "phone"],
  ])("%s is masked as %s", (key, category) => {
    expect(redact({ [key]: "x1" })[key]).toBe(`[REDACTED:${category}]`);
  });
});

describe("a number under a key that names a secret and ends as a counter", () => {
  it.each([
    "tokenCount",
    "tokenCounts",
    "tokenFailed",
    "tokenLength",
    "tokenMs",
    "tokenSent",
    "tokenSize",
    "tokenTotal",
  ])("%s keeps the number", (key) => {
    expect(redact({ [key]: 3 })[key]).toBe(3);
  });
});

describe("a sensitive key with no value", () => {
  it("does not say there was one", () => {
    const { account } = redact({ account: { password: undefined } }) as {
      account: Record<string, unknown>;
    };

    expect(account.password).toBeUndefined();
  });
});
