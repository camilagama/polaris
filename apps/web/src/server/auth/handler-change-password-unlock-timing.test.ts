import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  handleChangePasswordRequest,
  type PasswordChangeEffects,
} from "./handler";
import { loginLockKey } from "./login-lock-key";
import {
  createMemoryLoginLockStore,
  createPasswordTestAuth,
  createVerifiedPasswordUser,
  jsonRequest,
  signInCookie,
  testSecret,
} from "./password-test-support";

const START = new Date("2026-10-20T12:00:00.000Z");
const wrong = "a senha atual que não é esta, de jeito nenhum";
const newPassword = "Outra senha longa e segura para 2026";

describe("the unlock e-mail of the change of password", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ["Date"] });
    for (const method of ["error", "log", "warn", "info"] as const) {
      vi.spyOn(console, method).mockImplementation(() => undefined);
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("goes out on the fifth wrong current password itself, not only on the next attempt", async () => {
    const parts = createPasswordTestAuth();
    const email = "troca-aviso@example.invalid";
    await createVerifiedPasswordUser(parts.auth, email);
    const cookie = await signInCookie(parts.auth, email);
    const memory = createMemoryLoginLockStore();
    const sendUnlock = vi.fn((_email: string, _key: string) =>
      Promise.resolve()
    );
    const effects: PasswordChangeEffects = {
      bumpAuthorizationEpoch: () => Promise.resolve(),
      loginLock: { secret: testSecret, sendUnlock, store: memory.store },
      requestId: "req-unlock-timing",
      runInBackground: () => undefined,
      sendPasswordNotice: () => Promise.resolve(),
      writeAuditEvent: () => Promise.resolve(),
    };
    const key = await loginLockKey(testSecret, email);
    const change = () =>
      handleChangePasswordRequest(
        parts.auth,
        jsonRequest(
          "/api/auth/change-password",
          { currentPassword: wrong, newPassword },
          { cookie }
        ),
        effects
      );

    for (let count = 1; count <= 4; count += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: the attempts count one after the other
      await change();
    }
    expect(sendUnlock).not.toHaveBeenCalled();
    const fifth = await change();

    expect(fifth.status).toBe(400);
    expect(sendUnlock).toHaveBeenCalledTimes(1);
    expect(sendUnlock).toHaveBeenCalledWith(email, key);
  });
});
