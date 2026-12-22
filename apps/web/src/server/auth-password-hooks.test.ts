import type { BetterAuthPlugin } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { testUtils } from "better-auth/plugins";
import type { GoogleOptions } from "better-auth/social-providers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthEmailDelivery, AuthSecurityAuditEvent } from "./auth";
import { createBetterAuth } from "./auth";
import { googleTestProfile } from "./auth/google-profile-test-support";
import { SIGN_UP_LEGAL_ACCEPTANCE } from "./auth/legal-acceptance-test-support";
import { createTestPasswordHasher } from "./auth/password-hash-test-support";

const testSecret = "test-only-better-auth-secret-32-bytes";
const testBaseURL = "http://localhost";
const setCookieSplitPattern = /,(?=\s*[^;,=\s]+=)/;
const expiredCookiePattern = /;\s*max-age=0/i;
const PASSWORD_ERROR_CODE = /^password_/;
const JSON_HEADERS = {
  "content-type": "application/json",
  origin: testBaseURL,
};

interface VerificationEmail {
  email: string;
  token: string;
  url: string;
}

function createHarness() {
  const auditEvents: AuthSecurityAuditEvent[] = [];
  const verificationEmails: VerificationEmail[] = [];
  const emailDelivery: AuthEmailDelivery = {
    sendPasswordReset: () => Promise.resolve(),
    sendVerificationEmail: ({ user, token, url }) => {
      verificationEmails.push({ email: user.email, token, url });
      return Promise.resolve();
    },
  };
  const googleProvider: GoogleOptions = {
    accessType: "online",
    clientId: "google-test-client",
    clientSecret: "google-test-secret",
    disableIdTokenSignIn: true,
    getUserInfo: () =>
      Promise.resolve({
        data: googleTestProfile(
          "google-subject-1",
          "google@example.invalid",
          true
        ),
        user: {
          email: "google@example.invalid",
          emailVerified: true,
          name: "Google Test User",
        },
      }),
    redirectURI: `${testBaseURL}/api/auth/callback/google`,
    verifyIdToken: () => Promise.resolve(true),
  };
  const auth = createBetterAuth({
    auditEventWriter: (event) => {
      auditEvents.push(event);
      return Promise.resolve();
    },
    baseURL: testBaseURL,
    databaseAdapter: memoryAdapter({
      account: [],
      session: [],
      user: [],
      verification: [],
    }),
    emailDelivery,
    googleProvider,
    passwordHasher: createTestPasswordHasher(),
    plugins: [testUtils() as unknown as BetterAuthPlugin],
    requestId: "auth-hooks-test-request",
    secret: testSecret,
  });
  return { auditEvents, auth, verificationEmails };
}

function cookieHeader(headers: Headers): string {
  const values =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : (headers.get("set-cookie") ?? "").split(setCookieSplitPattern);
  return values
    .filter((value) => value.length > 0 && !expiredCookiePattern.test(value))
    .map((value) => value.split(";")[0]?.trim() ?? "")
    .filter((value) => value.length > 0 && !value.endsWith("="))
    .join("; ");
}

function postJson(
  auth: ReturnType<typeof createHarness>["auth"],
  path: string,
  body: unknown,
  cookie?: string
) {
  return auth.handler(
    new Request(`${testBaseURL}${path}`, {
      body: JSON.stringify(body),
      headers: cookie ? { ...JSON_HEADERS, cookie } : JSON_HEADERS,
      method: "POST",
    })
  );
}

async function signedInWithPassword(
  harness: ReturnType<typeof createHarness>,
  email: string,
  password: string
) {
  const signUp = await postJson(harness.auth, "/api/auth/sign-up/email", {
    email,
    legalAcceptance: SIGN_UP_LEGAL_ACCEPTANCE,
    name: "Hook Test User",
    password,
  });
  expect(signUp.status).toBe(200);
  const verification = harness.verificationEmails.find(
    (entry) => entry.email === email
  );
  const url = new URL(verification?.url as string);
  const verify = await harness.auth.handler(
    new Request(
      `${testBaseURL}${url.pathname}?token=${encodeURIComponent(verification?.token ?? "")}`,
      { headers: { origin: testBaseURL } }
    )
  );
  expect(verify.status).toBe(200);
  const login = await postJson(harness.auth, "/api/auth/sign-in/email", {
    email,
    password,
  });
  expect(login.status).toBe(200);
  return cookieHeader(login.headers);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the password policy at sign-up", () => {
  it("refuses a password that breaks the policy before any user or e-mail is created", async () => {
    const harness = createHarness();

    const response = await postJson(harness.auth, "/api/auth/sign-up/email", {
      email: "weak@example.com",
      legalAcceptance: SIGN_UP_LEGAL_ACCEPTANCE,
      name: "Weak Password",
      password: "abc",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: expect.stringMatching(PASSWORD_ERROR_CODE),
    });
    expect(harness.verificationEmails).toEqual([]);
  });
});

describe("the current password of a change of password", () => {
  it("is refused with the policy's 400 when it holds a lone surrogate, as the new password is, never as a server fault", async () => {
    const harness = createHarness();
    const cookie = await signedInWithPassword(
      harness,
      "change@example.com",
      "Senha forte de teste 2026!"
    );

    const response = await postJson(
      harness.auth,
      "/api/auth/change-password",
      {
        currentPassword: "Senha forte de teste 2026!\ud800",
        newPassword: "Outra senha forte 2027!",
      },
      cookie
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "password_invalid_unicode",
    });
  });

  it("still changes the password when the current one is right", async () => {
    const harness = createHarness();
    const cookie = await signedInWithPassword(
      harness,
      "change-ok@example.com",
      "Senha forte de teste 2026!"
    );

    const response = await postJson(
      harness.auth,
      "/api/auth/change-password",
      {
        currentPassword: "Senha forte de teste 2026!",
        newPassword: "Outra senha forte 2027!",
      },
      cookie
    );

    expect(response.status).toBe(200);
  });
});

describe("the linking of Google", () => {
  it("answers provider_not_supported to any provider but Google, before Better Auth looks it up", async () => {
    const harness = createHarness();
    const cookie = await signedInWithPassword(
      harness,
      "link@example.com",
      "Senha forte de teste 2026!"
    );

    const response = await postJson(
      harness.auth,
      "/api/auth/link-social",
      { callbackURL: "/settings/account", provider: "github" },
      cookie
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "provider_not_supported",
    });
  });
});
