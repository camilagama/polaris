import { describe, expect, it, vi } from "vitest";
import {
  handleEmailSignInWithLock,
  isEmailSignInRequest,
  type LoginLockStore,
  responseErrorCode,
} from "./login-lock";

/**
 * The edges of the lock of the sign-in by e-mail that need no account: which requests are the sign-in, how long an
 * e-mail the lock still reads, and what is read from the body of an answer that is not an object. The store is a
 * set of spies and Better Auth is one answer written by hand.
 */
const ORIGIN = "https://app.example";
const SIGN_IN = `${ORIGIN}/api/auth/sign-in/email`;
const DOMAIN = "@example.invalid";

describe("which requests are the sign-in by e-mail", () => {
  it.each([
    ["a POST to the path", "POST", SIGN_IN, true],
    ["a POST to the path with a query", "POST", `${SIGN_IN}?next=%2F`, true],
    ["a GET to the path", "GET", SIGN_IN, false],
    ["a POST to a path that starts with it", "POST", `${SIGN_IN}/extra`, false],
    [
      "a POST to a path that ends with it",
      "POST",
      `${ORIGIN}/x/api/auth/sign-in/email`,
      false,
    ],
    [
      "a POST to the sign-up",
      "POST",
      `${ORIGIN}/api/auth/sign-up/email`,
      false,
    ],
    [
      "a POST to another sign-in",
      "POST",
      `${ORIGIN}/api/auth/sign-in/social`,
      false,
    ],
  ])("%s: %s", (_name, method, url, expected) => {
    expect(isEmailSignInRequest(new Request(url, { method }))).toBe(expected);
  });
});

describe("how long an e-mail the lock still reads", () => {
  const attemptWith = async (length: number) => {
    const email = `${"a".repeat(length - DOMAIN.length)}${DOMAIN}`;
    const store: LoginLockStore = {
      begin: vi.fn(() =>
        Promise.resolve({
          allowed: true,
          newlyLocked: false,
          retryAfterSeconds: 0,
        })
      ),
      clear: vi.fn(() => Promise.resolve()),
      failed: vi.fn(() => Promise.resolve(false)),
      issueUnlock: vi.fn(() => Promise.resolve(false)),
      unlock: vi.fn(() => Promise.resolve("invalid" as const)),
    };
    const signIn = vi.fn(() =>
      Promise.resolve(new Response(null, { status: 200 }))
    );
    expect(email).toHaveLength(length);
    await handleEmailSignInWithLock(
      new Request(SIGN_IN, {
        body: JSON.stringify({ email, password: "x" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
      {
        recordRefusal: () => Promise.resolve(),
        runInBackground: () => undefined,
        secret: "k".repeat(32),
        sendUnlock: () => Promise.resolve(),
        signIn,
        store,
      }
    );
    return { signIn, store };
  };

  it("reserves an attempt for an e-mail of exactly 320 characters", async () => {
    const { store } = await attemptWith(320);
    expect(store.begin).toHaveBeenCalledTimes(1);
  });

  it("leaves an e-mail of 321 characters to Better Auth, with no attempt reserved", async () => {
    const { signIn, store } = await attemptWith(321);
    expect(store.begin).not.toHaveBeenCalled();
    expect(signIn).toHaveBeenCalledTimes(1);
  });
});

describe("the code of an answer", () => {
  it.each([
    [
      "an object with a code",
      JSON.stringify({ code: "EMAIL_NOT_VERIFIED" }),
      "EMAIL_NOT_VERIFIED",
    ],
    ["a code that is not a string", JSON.stringify({ code: 403 }), undefined],
    ["a JSON null", "null", undefined],
    ["a text that is not JSON", "not json", undefined],
  ])("reads %s", async (_name, body, expected) => {
    await expect(responseErrorCode(new Response(body))).resolves.toBe(expected);
  });
});
