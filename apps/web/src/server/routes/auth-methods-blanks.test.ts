import { describe, expect, it } from "vitest";
import { testPasswordPepper } from "../auth/password-hash-test-support";
import type { WorkerBindings } from "../environment";
import { authMethods } from "./auth-methods";

const limiter = { limit: () => Promise.resolve({ success: true }) };
const password = {
  AUTH_ABUSE_PROTECTION_ENABLED: "true",
  AUTH_EMAIL_FROM: "Polaris <no-reply@polaris.example>",
  AUTH_EMAIL_RATE_LIMITER: limiter,
  AUTH_PASSWORD_PEPPER: testPasswordPepper,
  AUTH_RATE_LIMITER: limiter,
  EMAIL_PASSWORD_AUTH_ENABLED: "true",
  RESEND_API_KEY: "re_test",
  TURNSTILE_SECRET_KEY: "secret-key",
};

const bindings = (extra: Record<string, unknown>) =>
  ({
    BETTER_AUTH_BASE_URL: "https://polaris.example",
    ...extra,
  }) as unknown as WorkerBindings;

describe("authMethods: blank values around a real one", () => {
  it.each([
    [
      "a blank id with a secret",
      { GOOGLE_CLIENT_ID: "  ", GOOGLE_CLIENT_SECRET: "secret" },
    ],
    [
      "an id with a blank secret",
      { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "  " },
    ],
  ])("does not offer Google with %s", (_name, google) => {
    expect(authMethods(bindings(google)).google).toBe(false);
  });

  it("hands the page the site key of the challenge without the spaces around it", () => {
    const methods = authMethods(
      bindings({
        ...password,
        TURNSTILE_SITE_KEY: "  1x00000000000000000000AA\n",
      })
    );

    expect(methods.emailPassword).toBe(true);
    expect(methods.turnstileSiteKey).toBe("1x00000000000000000000AA");
  });
});
