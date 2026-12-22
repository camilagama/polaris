import { describe, expect, it, vi } from "vitest";
import {
  handleEmailSignInWithLock,
  LOGIN_LOCK_MINUTES,
  type LoginLockStore,
} from "./login-lock";

const SIGN_IN = "https://app.example/api/auth/sign-in/email";

function lockStore(): LoginLockStore {
  return {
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
}

async function attemptWith(email: string) {
  const store = lockStore();
  const signIn = vi.fn(() =>
    Promise.resolve(new Response(null, { status: 400 }))
  );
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
}

describe("how long the lock lasts", () => {
  it("pins the number of minutes the unlock e-mail tells the user at 15", () => {
    expect(LOGIN_LOCK_MINUTES).toBe(15);
  });
});

describe("the shape of the e-mail the lock reserves an attempt for", () => {
  it.each([
    ["no local part", "@example.invalid"],
    ["no domain", "ana@"],
    ["only the at sign", "@"],
    ["no at sign", "ana.example.invalid"],
    ["a space in the local part", "a na@example.invalid"],
    ["a space in the domain", "ana@exa mple.invalid"],
    ["two at signs", "ana@@example.invalid"],
  ])(
    "leaves an e-mail with %s to Better Auth, with no attempt reserved",
    async (_name, email) => {
      const { signIn, store } = await attemptWith(email);
      expect(store.begin).not.toHaveBeenCalled();
      expect(signIn).toHaveBeenCalledTimes(1);
    }
  );

  it("reserves an attempt for an e-mail with a local part and a domain", async () => {
    const { store } = await attemptWith("ana@example.invalid");
    expect(store.begin).toHaveBeenCalledTimes(1);
  });
});
