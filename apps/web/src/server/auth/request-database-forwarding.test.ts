import { describe, expect, it, vi } from "vitest";
import type { AuthEmailDelivery } from "../auth";
import {
  newAuthRequestState,
  requestScopedDatabase,
  requestScopedEmailDelivery,
  runWithRequestScope,
} from "./request-database";

type Database = Parameters<typeof runWithRequestScope>[0]["database"];

class GuardedDatabase {
  readonly name = "guarded";
  readonly #secret = "inside";

  readSecret() {
    return this.#secret;
  }

  self() {
    return this;
  }
}

const asDatabase = (value: object) => value as unknown as Database;

describe("the state of a new request", () => {
  it("starts with nobody logging out, no IP recorded and no session refreshing", () => {
    const state = newAuthRequestState();

    expect(state.logoutActorId).toBeNull();
    expect(state.recordedSessionIps.size).toBe(0);
    expect(state.refreshing.has({})).toBe(false);
  });
});

describe("the e-mail delivery of the running request", () => {
  const input = { to: "dono@example.invalid" } as unknown as Parameters<
    NonNullable<AuthEmailDelivery["sendExistingAccount"]>
  >[0];

  it("hands the existing-account e-mail to the delivery of the request", async () => {
    const sendExistingAccount = vi.fn(() => Promise.resolve());
    const emailDelivery = {
      sendExistingAccount,
      sendPasswordReset: vi.fn(),
      sendVerificationEmail: vi.fn(),
    } as unknown as AuthEmailDelivery;

    await runWithRequestScope(
      { database: asDatabase({}), emailDelivery, requestId: "r" },
      () =>
        requestScopedEmailDelivery().sendExistingAccount?.(input) ??
        Promise.resolve()
    );

    expect(sendExistingAccount).toHaveBeenCalledExactlyOnceWith(input);
  });

  it("sends nothing and still resolves when the delivery has no existing-account e-mail", async () => {
    const emailDelivery = {
      sendPasswordReset: vi.fn(),
      sendVerificationEmail: vi.fn(),
    } as unknown as AuthEmailDelivery;

    await expect(
      runWithRequestScope(
        { database: asDatabase({}), emailDelivery, requestId: "r" },
        () =>
          requestScopedEmailDelivery().sendExistingAccount?.(input) ??
          Promise.resolve()
      )
    ).resolves.toBeUndefined();
  });
});

describe("the database proxy toward the database of the running request", () => {
  const scoped = () => requestScopedDatabase() as unknown as GuardedDatabase;

  it("calls the methods of the real database, so its private fields stay reachable", async () => {
    const database = new GuardedDatabase();

    await runWithRequestScope(
      { database: asDatabase(database), requestId: "r" },
      () => {
        expect(scoped().readSecret()).toBe("inside");
        expect(scoped().self()).toBe(database);
        return Promise.resolve();
      }
    );
  });

  it("answers the in operator from the database of the request", async () => {
    await runWithRequestScope(
      { database: asDatabase(new GuardedDatabase()), requestId: "r" },
      () => {
        expect("name" in scoped()).toBe(true);
        expect("absent" in scoped()).toBe(false);
        return Promise.resolve();
      }
    );
  });

  it("refuses to be sealed and stays extensible inside a request", async () => {
    await runWithRequestScope(
      { database: asDatabase(new GuardedDatabase()), requestId: "r" },
      () => {
        const proxy = requestScopedDatabase();

        expect(Reflect.preventExtensions(proxy)).toBe(false);
        expect(Object.isExtensible(proxy)).toBe(true);
        return Promise.resolve();
      }
    );
  });
});
