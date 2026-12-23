import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "./app";
import { type AuthSecurityAuditEvent, createBetterAuth } from "./auth";
import { createTestPasswordHasher } from "./auth/password-hash-test-support";
import { withSocialRateLimit } from "./auth/social-rate-limit-test-support";
import type { WorkerBindings } from "./environment";

const baseURL = "http://localhost";
const secret = "test-only-better-auth-secret-32-bytes";
const bindings = {
  BETTER_AUTH_BASE_URL: baseURL,
  BETTER_AUTH_SECRET: secret,
  HYPERDRIVE: { connectionString: "" },
} as WorkerBindings;

interface Flow {
  cookie: string;
  state: string;
}

function createCallbackApp() {
  const auditEvents: AuthSecurityAuditEvent[] = [];
  const auth = createBetterAuth({
    auditEventWriter: (event) => {
      auditEvents.push(event);
      return Promise.resolve();
    },
    baseURL,
    databaseAdapter: memoryAdapter({
      account: [],
      session: [],
      user: [],
      verification: [],
    }),
    googleProvider: {
      clientId: "google-test-client",
      clientSecret: "google-test-secret",
      redirectURI: `${baseURL}/api/auth/callback/google`,
    },
    passwordHasher: createTestPasswordHasher(),
    secret,
  });
  const app = withSocialRateLimit(
    createServerApp({ authHandler: (request) => auth.handler(request) })
  );

  async function beginLogin(errorCallbackURL = "/auth-error"): Promise<Flow> {
    const response = await app.request(
      "/api/auth/sign-in/social",
      {
        body: JSON.stringify({
          callbackURL: "/dashboard",
          errorCallbackURL,
          provider: "google",
        }),
        headers: { "content-type": "application/json", origin: baseURL },
        method: "POST",
      },
      bindings
    );
    const { url } = (await response.json()) as { url: string };
    const state = new URL(url).searchParams.get("state");
    if (!state) {
      throw new Error("The sign-in answered without a state.");
    }
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    return { cookie, state };
  }

  function callback(query: Record<string, string>, cookie: string) {
    return app.request(
      `/api/auth/callback/google?${new URLSearchParams(query)}`,
      { headers: { cookie } },
      bindings
    );
  }

  return { auditEvents, beginLogin, callback };
}

function silenceBetterAuthLogs() {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("audit of a failed Google callback, through the real handler", () => {
  it.each([
    {
      expectedLocation: `${baseURL}/api/auth/error?error=state_not_found`,
      name: "no state",
      query: () => ({ code: "secret-code" }),
    },
    {
      expectedLocation: `${baseURL}/api/auth/error?error=state_mismatch`,
      name: "a state that no sign-in issued",
      query: () => ({ code: "secret-code", state: "secret-forged-state" }),
    },
    {
      expectedLocation: "/auth-error?error=state_mismatch",
      name: "the state of another sign-in",
      query: (_own: Flow, other: Flow) => ({
        code: "secret-code",
        state: other.state,
      }),
    },
    {
      expectedLocation: "/auth-error?error=no_code",
      name: "no code",
      query: (own: Flow) => ({ state: own.state }),
    },
  ])("records invalid_callback for $name", async (scenario) => {
    silenceBetterAuthLogs();
    const { auditEvents, beginLogin, callback } = createCallbackApp();
    const own = await beginLogin();
    const other = await beginLogin();
    auditEvents.length = 0;
    const query = scenario.query(own, other);

    const response = await callback(query, own.cookie);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(scenario.expectedLocation);
    expect(
      auditEvents.map(({ errorCode, eventType }) => ({ errorCode, eventType }))
    ).toEqual([
      { errorCode: "invalid_callback", eventType: "google_callback_failed" },
    ]);
    for (const value of Object.values(query)) {
      expect(JSON.stringify(auditEvents)).not.toContain(value);
    }
  });

  it("keeps callback_failed for a redirect with another error", async () => {
    silenceBetterAuthLogs();
    const { auditEvents, beginLogin, callback } = createCallbackApp();
    const own = await beginLogin();
    auditEvents.length = 0;
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        Response.json({ error: "invalid_grant" }, { status: 400 })
      )
    );

    const response = await callback(
      { code: "secret-code", state: own.state },
      own.cookie
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/auth-error?error=invalid_code"
    );
    expect(
      auditEvents.map(({ errorCode, eventType }) => ({ errorCode, eventType }))
    ).toEqual([
      { errorCode: "callback_failed", eventType: "google_callback_failed" },
    ]);
  });

  it("reads the error the callback appended, not one the sign-in put in the error URL", async () => {
    silenceBetterAuthLogs();
    const { auditEvents, beginLogin, callback } = createCallbackApp();
    const own = await beginLogin("/auth-error?error=no_code");
    auditEvents.length = 0;
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        Response.json({ error: "invalid_grant" }, { status: 400 })
      )
    );

    const response = await callback(
      { code: "secret-code", state: own.state },
      own.cookie
    );

    expect(response.headers.get("location")).toBe(
      "/auth-error?error=no_code&error=invalid_code"
    );
    expect(
      auditEvents.map(({ errorCode, eventType }) => ({ errorCode, eventType }))
    ).toEqual([
      { errorCode: "callback_failed", eventType: "google_callback_failed" },
    ]);
  });
});
