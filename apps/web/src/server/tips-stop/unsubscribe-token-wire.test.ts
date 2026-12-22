import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createUnsubscribeToken,
  verifyUnsubscribeToken,
} from "./unsubscribe-token";

const SECRET = "s".repeat(40);
const secrets = { current: SECRET };

const base64Url = (bytes: Uint8Array | string) =>
  Buffer.from(bytes).toString("base64url");

/** The token as it was sent in the e-mails, written here without the module. */
function sentToken(userBytes: Uint8Array | string): string {
  const mac = createHmac("sha256", SECRET)
    .update("polaris/email-tips-stop/v1\u0000")
    .update(userBytes)
    .digest();
  return `${base64Url(userBytes)}.${base64Url(mac)}`;
}

describe("a link already sent keeps working", () => {
  it("is the ID and the HMAC of the purpose and the ID, in this exact text", async () => {
    const user = "Kq3vXbX0f1Lr9_-zUa2W";

    await expect(createUnsubscribeToken(secrets, user)).resolves.toBe(
      sentToken(user)
    );
    await expect(
      verifyUnsubscribeToken(secrets, sentToken(user))
    ).resolves.toBe(user);
  });
});

describe("a mangled person in a token", () => {
  it("is refused, not a fault, when its bytes are not text", async () => {
    const [, mac = ""] = sentToken("abc").split(".");
    const notText = `${base64Url(new Uint8Array([0xff, 0xfe, 0xfd]))}.${mac}`;

    await expect(verifyUnsubscribeToken(secrets, notText)).resolves.toBe(
      undefined
    );
  });

  it("is refused when the same ID is written with the spare bits of its last character set", async () => {
    // one byte takes two characters and leaves four spare bits, clear in the one form the app writes
    const [userPart = "", mac = ""] = sentToken("a").split(".");
    expect(userPart).toBe("YQ");

    await expect(verifyUnsubscribeToken(secrets, `YR.${mac}`)).resolves.toBe(
      undefined
    );
  });
});
