import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import {
  handleBetterAuthRequest,
  handleEmailVerificationRequest,
  handleLoginUnlockRequest,
} from "./handler";
import { testPasswordPepper } from "./password-hash-test-support";

const baseURL = "https://polaris.example.invalid";
const requestId = "5f0f3a0e-9d63-4d7b-8a93-6f9a1f0f3a0e";

const validBindings: WorkerBindings = {
  AUTH_EMAIL_FROM: "Polaris <no-reply@example.invalid>",
  AUTH_PASSWORD_PEPPER: testPasswordPepper,
  BETTER_AUTH_BASE_URL: baseURL,
  BETTER_AUTH_SECRET: "a".repeat(32),
  EMAIL_PASSWORD_AUTH_ENABLED: "true",
  HYPERDRIVE: { connectionString: "postgresql://tenant.invalid/neondb" },
  RESEND_API_KEY: "re_test_only",
};

const closedVariants: [string, WorkerBindings][] = [
  [
    "no session secret",
    { ...validBindings, BETTER_AUTH_SECRET: undefined as never },
  ],
  [
    "a 31-character session secret",
    { ...validBindings, BETTER_AUTH_SECRET: "a".repeat(31) },
  ],
  [
    "no base URL",
    { ...validBindings, BETTER_AUTH_BASE_URL: undefined as never },
  ],
];

const doors: [
  string,
  (bindings: WorkerBindings) => Promise<Response>,
  boolean,
][] = [
  [
    "the /api/auth route of the app",
    async (bindings) =>
      createServerApp().request(
        "/api/auth/get-session",
        { headers: { origin: baseURL } },
        bindings
      ),
    true,
  ],
  [
    "handleBetterAuthRequest",
    (bindings) =>
      handleBetterAuthRequest(
        new Request(`${baseURL}/api/auth/get-session`),
        bindings,
        requestId
      ),
    false,
  ],
  [
    "handleLoginUnlockRequest",
    (bindings) =>
      handleLoginUnlockRequest(
        new Request(`${baseURL}/api/login-unlock`, {
          body: JSON.stringify({ token: "abc" }),
          headers: { "content-type": "application/json", origin: baseURL },
          method: "POST",
        }),
        bindings,
        requestId
      ),
    false,
  ],
  [
    "handleEmailVerificationRequest",
    (bindings) =>
      handleEmailVerificationRequest(
        new Request(`${baseURL}/api/email-verification`, {
          body: JSON.stringify({ token: "abc" }),
          headers: { "content-type": "application/json", origin: baseURL },
          method: "POST",
        }),
        bindings,
        requestId
      ),
    false,
  ],
];

function databaseNotConfiguredLogs(logger: { mock: { calls: unknown[][] } }) {
  return logger.mock.calls.filter(([entry]) => {
    const event = (entry as { event?: unknown } | undefined)?.event;
    return event === "auth_database_not_configured";
  });
}

describe("the session secret and the base URL gate /api/auth", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.each(doors)("%s", (_door, call, addsRequestId) => {
    it.each(closedVariants)(
      "answers 503 auth_unavailable with %s, before it reaches the database",
      async (_variant, bindings) => {
        const logger = vi
          .spyOn(console, "error")
          .mockImplementation(() => undefined);
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.spyOn(console, "info").mockImplementation(() => undefined);

        const response = await call(bindings);

        expect(response.status).toBe(503);
        const body = await response.json();
        expect(body).toEqual(
          addsRequestId
            ? {
                error: { code: "auth_unavailable" },
                requestId: expect.any(String),
              }
            : { error: { code: "auth_unavailable" } }
        );
        expect(databaseNotConfiguredLogs(logger)).toHaveLength(0);
      }
    );

    it("lets a 32-character secret with a base URL past the gate, to the 503 of the database", async () => {
      const logger = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      vi.spyOn(console, "info").mockImplementation(() => undefined);

      const response = await call(validBindings);

      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        error: { code: "auth_unavailable" },
      });
      expect(databaseNotConfiguredLogs(logger)).toHaveLength(1);
    });
  });

  describe("handleBetterAuthRequest before its own early answers", () => {
    const tokenInUrl = () =>
      new Request(`${baseURL}/api/auth/verify-email?token=abc`);

    it.each(closedVariants)(
      "answers 503 auth_unavailable with %s, ahead of the 404 of a route closed by design",
      async (_variant, bindings) => {
        const logger = vi
          .spyOn(console, "error")
          .mockImplementation(() => undefined);

        const response = await handleBetterAuthRequest(
          tokenInUrl(),
          bindings,
          requestId
        );

        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({
          error: { code: "auth_unavailable" },
        });
        expect(databaseNotConfiguredLogs(logger)).toHaveLength(0);
      }
    );

    it("lets a 32-character secret with a base URL past the gate, to the 404 of that route", async () => {
      const response = await handleBetterAuthRequest(
        tokenInUrl(),
        validBindings,
        requestId
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { code: "not_found" } });
    });

    const googleCallback = () =>
      new Request(`${baseURL}/api/auth/callback/google`);
    const emailSignIn = () =>
      new Request(`${baseURL}/api/auth/sign-in/email`, {
        body: JSON.stringify({
          email: "owner@example.invalid",
          password: "not-a-real-password",
        }),
        headers: { "content-type": "application/json", origin: baseURL },
        method: "POST",
      });
    const withoutGoogle = (bindings: WorkerBindings): WorkerBindings => ({
      ...bindings,
      GOOGLE_CLIENT_ID: undefined as never,
      GOOGLE_CLIENT_SECRET: undefined as never,
    });
    const withoutEmailPassword = (
      bindings: WorkerBindings
    ): WorkerBindings => ({
      ...bindings,
      EMAIL_PASSWORD_AUTH_ENABLED: "false",
    });

    it.each(closedVariants)(
      "answers 503 auth_unavailable with %s, ahead of the refusal of Google without credentials",
      async (_variant, bindings) => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        const response = await handleBetterAuthRequest(
          googleCallback(),
          withoutGoogle(bindings),
          requestId
        );

        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({
          error: { code: "auth_unavailable" },
        });
      }
    );

    it.each(closedVariants)(
      "answers 503 auth_unavailable with %s, ahead of the refusal of email and password turned off",
      async (_variant, bindings) => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        const response = await handleBetterAuthRequest(
          emailSignIn(),
          withoutEmailPassword(bindings),
          requestId
        );

        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({
          error: { code: "auth_unavailable" },
        });
      }
    );

    it("lets a 32-character secret with a base URL past the gate, to the refusal of Google without credentials", async () => {
      const response = await handleBetterAuthRequest(
        googleCallback(),
        withoutGoogle(validBindings),
        requestId
      );

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: { code: "auth_provider_unavailable" },
      });
    });

    it("lets a 32-character secret with a base URL past the gate, to the refusal of email and password turned off", async () => {
      const response = await handleBetterAuthRequest(
        emailSignIn(),
        withoutEmailPassword(validBindings),
        requestId
      );

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: { code: "auth_email_unavailable" },
      });
    });
  });
});
