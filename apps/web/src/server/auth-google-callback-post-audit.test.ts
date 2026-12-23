import type { BetterAuthPlugin } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { testUtils } from "better-auth/plugins";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "./app";
import { type AuthSecurityAuditEvent, createBetterAuth } from "./auth";
import type { AccessLogWriter } from "./auth/access-log";
import { googleTestProfile } from "./auth/google-profile-test-support";
import { createTestPasswordHasher } from "./auth/password-hash-test-support";
import { withSocialRateLimit } from "./auth/social-rate-limit-test-support";
import type { WorkerBindings } from "./environment";

const baseURL = "http://localhost";
const callbackURL = `${baseURL}/api/auth/callback/google`;
const secret = "test-only-better-auth-secret-32-bytes";
const email = "google@example.invalid";
const bindings = {
  BETTER_AUTH_BASE_URL: baseURL,
  BETTER_AUTH_SECRET: secret,
  HYPERDRIVE: { connectionString: "" },
} as WorkerBindings;

type AccessEntry = Parameters<AccessLogWriter>[0];

interface TestAuthHelpers {
  createUser: (overrides: Record<string, unknown>) => { id: string };
  login: (options: { userId: string }) => Promise<{ headers: Headers }>;
  saveUser: (user: { id: string }) => Promise<{ id: string }>;
}

function cookiesOf(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
}

function createCallbackApp() {
  const auditEvents: AuthSecurityAuditEvent[] = [];
  const accessEntries: AccessEntry[] = [];
  const auth = createBetterAuth({
    accessLogWriter: (entry) => {
      accessEntries.push(entry);
      return Promise.resolve(true);
    },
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
      disableIdTokenSignIn: true,
      getUserInfo: () =>
        Promise.resolve({
          data: googleTestProfile("google-subject-1", email, true),
          user: { email, emailVerified: true, name: "Google Test User" },
        }),
      redirectURI: callbackURL,
    },
    passwordHasher: createTestPasswordHasher(),
    plugins: [testUtils() as unknown as BetterAuthPlugin],
    secret,
  });
  const app = withSocialRateLimit(
    createServerApp({ authHandler: (request) => auth.handler(request) })
  );

  function forget() {
    auditEvents.length = 0;
    accessEntries.length = 0;
  }

  async function signedInUser() {
    const helpers = (
      (await auth.$context) as unknown as { test: TestAuthHelpers }
    ).test;
    const user = await helpers.saveUser(
      helpers.createUser({ email, emailVerified: true })
    );
    const { headers } = await helpers.login({ userId: user.id });
    forget();
    return { cookie: headers.get("cookie") ?? "", id: user.id };
  }

  async function begin(path: "link-social" | "sign-in/social", cookie = "") {
    const response = await app.request(
      `/api/auth/${path}`,
      {
        body: JSON.stringify({
          callbackURL: "/dashboard",
          errorCallbackURL: "/auth-error",
          provider: "google",
        }),
        headers: {
          "content-type": "application/json",
          cookie,
          origin: baseURL,
        },
        method: "POST",
      },
      bindings
    );
    expect(response.status).toBe(200);
    const { url } = (await response.json()) as { url: string };
    const state = new URL(url).searchParams.get("state") ?? "";
    expect(state).not.toBe("");
    forget();
    return {
      cookie: [cookie, cookiesOf(response.headers)].filter(Boolean).join("; "),
      state,
    };
  }

  function get(url: string, cookie: string) {
    return app.request(url, { headers: { cookie } }, bindings);
  }

  function post(
    request: { body?: Record<string, string>; query?: Record<string, string> },
    cookie: string
  ) {
    return app.request(
      `${callbackURL}?${new URLSearchParams(request.query)}`,
      {
        ...(request.body
          ? { body: new URLSearchParams(request.body).toString() }
          : {}),
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie,
          origin: baseURL,
        },
        method: "POST",
      },
      bindings
    );
  }

  return {
    accessEntries,
    auditEvents,
    begin,
    get,
    post,
    signedInUser,
  };
}

function relayTarget(response: Response): string {
  expect(response.status).toBe(302);
  const location = response.headers.get("location") ?? "";
  expect(location.startsWith(`${callbackURL}?`)).toBe(true);
  return location;
}

function outcomes(events: AuthSecurityAuditEvent[]) {
  return events.map(({ actorId, errorCode, eventType }) => ({
    actorId,
    errorCode,
    eventType,
  }));
}

const forgedPosts = [
  {
    getErrorCode: "invalid_callback",
    name: "a forged state in the body",
    request: {
      body: { code: "secret-code", state: "secret-forged-state" },
    },
  },
  {
    getErrorCode: "invalid_callback",
    name: "a forged state in the query",
    request: {
      query: { code: "secret-code", state: "secret-forged-state" },
    },
  },
  {
    getErrorCode: "invalid_callback",
    name: "an empty body",
    request: {},
  },
  {
    getErrorCode: "provider_error",
    name: "an error in the body",
    request: {
      body: { error: "no_code", error_description: "secret-description" },
    },
  },
  {
    getErrorCode: "provider_error",
    name: "an error in the query",
    request: {
      query: { error: "secret-error", state: "secret-forged-state" },
    },
  },
] as const;

// A session older than the renewal interval is renewed by the read the audit hook makes of it.
const dayInMs = 24 * 60 * 60 * 1000;
const sessions = [
  { ageInDays: 0, name: "without a session", signedIn: false },
  { ageInDays: 0, name: "with a session cookie", signedIn: true },
  { ageInDays: 2, name: "with a session due for renewal", signedIn: true },
] as const;

const signedInAt = new Date("2026-06-10T12:00:00.000Z");

const consoleOutput: unknown[][] = [];

beforeEach(() => {
  vi.useFakeTimers({ now: signedInAt, toFake: ["Date"] });
  consoleOutput.length = 0;
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      consoleOutput.push(args);
    });
  }
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      Response.json({
        access_token: "test-access-token",
        expires_in: 3600,
        id_token: "test-id-token",
        scope: "openid email profile",
        token_type: "Bearer",
      })
    )
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("audit of a POST to the Google callback, through the real handler", () => {
  describe.each(sessions)("$name", ({ ageInDays, signedIn }) => {
    it.each(forgedPosts)(
      "records nothing on the relay of $name, and one failure on the GET that follows",
      async ({ getErrorCode, request }) => {
        const { accessEntries, auditEvents, get, post, signedInUser } =
          createCallbackApp();
        const session = signedIn ? await signedInUser() : undefined;
        const cookie = session?.cookie ?? "";
        vi.setSystemTime(signedInAt.getTime() + ageInDays * dayInMs);

        const relay = await post(request, cookie);

        const target = relayTarget(relay);
        expect(auditEvents).toEqual([]);
        expect(accessEntries.map(({ event }) => event)).toEqual(
          ageInDays > 0 ? ["session_refreshed"] : []
        );

        const followed = await get(target, cookie);

        expect(followed.status).toBe(302);
        expect(outcomes(auditEvents)).toEqual([
          {
            actorId: session?.id ?? null,
            errorCode: getErrorCode,
            eventType: "google_callback_failed",
          },
        ]);
        const written = JSON.stringify([
          auditEvents,
          accessEntries,
          consoleOutput,
        ]);
        for (const value of [
          "secret-code",
          "secret-forged-state",
          "secret-description",
          "secret-error",
        ]) {
          expect(written).not.toContain(value);
        }
      }
    );
  });

  it("leaves the success to the GET that consumes the state a POST relayed", async () => {
    const { auditEvents, begin, get, post } = createCallbackApp();
    const flow = await begin("sign-in/social");

    const relay = await post(
      { body: { code: "secret-code", state: flow.state } },
      flow.cookie
    );

    const target = relayTarget(relay);
    expect(auditEvents).toEqual([]);

    await get(target, flow.cookie);

    expect(auditEvents.map(({ eventType }) => eventType)).toEqual([
      "google_callback_succeeded",
    ]);
  });
});

describe("a Google callback that consumes no state", () => {
  describe.each(sessions)("$name", ({ ageInDays, signedIn }) => {
    it.each([
      { name: "no state", query: "code=secret-code" },
      { name: "an empty state", query: "code=secret-code&state=" },
      { name: "a forged state", query: "code=secret-code&state=forged" },
      { name: "a provider error and no state", query: "error=access_denied" },
    ])("is not a success on a GET with $name", async ({ query }) => {
      const { auditEvents, get, signedInUser } = createCallbackApp();
      const cookie = signedIn ? (await signedInUser()).cookie : "";
      vi.setSystemTime(signedInAt.getTime() + ageInDays * dayInMs);

      await get(`${callbackURL}?${query}`, cookie);

      expect(auditEvents.map(({ eventType }) => eventType)).toEqual([
        "google_callback_failed",
      ]);
    });
  });
});

// `invalid_callback_request` is the redirect of the route's own parse of the query. The endpoint validates the query
// against the same schema before the route runs, so through the handler the second parse has nothing left to reject.
describe("a malformed query on the callback GET", () => {
  it.each(["state=one&state=two", "code=one&code=two", "error=one&error=two"])(
    "is refused before the route reads it: %s",
    async (query) => {
      const { get } = createCallbackApp();

      const response = await get(`${callbackURL}?${query}`, "");

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.headers.get("location")).toBeNull();
    }
  );

  it.each(["", "__proto__=x", "unknown=x", "state"])(
    "reaches the route as a missing state, not as a bad request: '%s'",
    async (query) => {
      const { get } = createCallbackApp();

      const response = await get(`${callbackURL}?${query}`, "");

      expect(response.headers.get("location")).toBe(
        `${baseURL}/api/auth/error?error=state_not_found`
      );
    }
  );
});

describe("a legitimate Google callback", () => {
  it("records the sign-in with the user it signed in as the actor", async () => {
    const { auditEvents, begin, get } = createCallbackApp();
    const flow = await begin("sign-in/social");

    const callback = await get(
      `${callbackURL}?code=secret-code&state=${encodeURIComponent(flow.state)}`,
      flow.cookie
    );
    const session = await get(
      "/api/auth/get-session",
      cookiesOf(callback.headers)
    );
    const { user } = (await session.json()) as { user: { id: string } };

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect(outcomes(auditEvents)).toEqual([
      {
        actorId: user.id,
        errorCode: null,
        eventType: "google_callback_succeeded",
      },
    ]);
  });

  it.each([
    { name: "a session in date", renewalDue: false },
    { name: "a session due for renewal on the callback", renewalDue: true },
  ])(
    "records the account linking with the signed-in user as the actor, with $name",
    async ({ renewalDue }) => {
      const { accessEntries, auditEvents, begin, get, signedInUser } =
        createCallbackApp();
      const session = await signedInUser();
      // the link starts just before the renewal is due, so that the callback's read is the one that renews
      const minuteInMs = 60 * 1000;
      const renewalAt = signedInAt.getTime() + dayInMs;
      if (renewalDue) {
        vi.setSystemTime(renewalAt - minuteInMs);
      }
      const flow = await begin("link-social", session.cookie);
      if (renewalDue) {
        vi.setSystemTime(renewalAt + minuteInMs);
      }

      const callback = await get(
        `${callbackURL}?code=secret-code&state=${encodeURIComponent(flow.state)}`,
        flow.cookie
      );

      expect(callback.headers.get("location")).toBe("/dashboard");
      expect(accessEntries.map(({ event }) => event)).toEqual(
        renewalDue ? ["session_refreshed"] : []
      );
      expect(outcomes(auditEvents)).toEqual([
        {
          actorId: session.id,
          errorCode: null,
          eventType: "google_callback_succeeded",
        },
      ]);
    }
  );
});
