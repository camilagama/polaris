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

function createCallbackApp({ providerEmail = email } = {}) {
  const auditEvents: AuthSecurityAuditEvent[] = [];
  const accessEntries: AccessEntry[] = [];
  const tables = { account: [], session: [], user: [], verification: [] };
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
    databaseAdapter: memoryAdapter(tables),
    googleProvider: {
      clientId: "google-test-client",
      clientSecret: "google-test-secret",
      disableIdTokenSignIn: true,
      getUserInfo: () =>
        Promise.resolve({
          data: googleTestProfile("google-subject-1", providerEmail, true),
          user: {
            email: providerEmail,
            emailVerified: true,
            name: "Google Test User",
          },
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

  async function begin(
    path: "link-social" | "sign-in/social",
    cookie = "",
    targets: { callbackURL?: string; errorCallbackURL?: string | undefined } = {
      errorCallbackURL: "/auth-error",
    }
  ) {
    const response = await app.request(
      `/api/auth/${path}`,
      {
        body: JSON.stringify({
          callbackURL: "/dashboard",
          provider: "google",
          ...targets,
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

  // A body of the wrong type, and a repeated parameter, do not fit in the helpers above.
  function send(
    url: string,
    init: { body?: string; headers: Record<string, string>; method: string }
  ) {
    return app.request(url, init, bindings);
  }

  function breakAccountTable() {
    Object.defineProperty(tables, "account", {
      get: () => {
        throw new Error("The account table is unavailable.");
      },
    });
  }

  return {
    accessEntries,
    auditEvents,
    breakAccountTable,
    begin,
    get,
    post,
    send,
    signedInUser,
  };
}

// An `Error` serializes as `{}`: its message and stack have to be read one by one.
function serialized(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item instanceof Error
      ? {
          ...item,
          cause: item.cause,
          message: item.message,
          stack: item.stack,
        }
      : item
  );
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
        const written = serialized([auditEvents, accessEntries, consoleOutput]);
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
      const { accessEntries, auditEvents, get, signedInUser } =
        createCallbackApp();
      const session = signedIn ? await signedInUser() : undefined;
      vi.setSystemTime(signedInAt.getTime() + ageInDays * dayInMs);

      await get(`${callbackURL}?${query}`, session?.cookie ?? "");

      expect(auditEvents.map(({ eventType }) => eventType)).toEqual([
        "google_callback_failed",
      ]);
      expect(
        accessEntries.map(({ event, userId }) => ({ event, userId }))
      ).toEqual([
        ...(ageInDays > 0
          ? [{ event: "session_refreshed", userId: session?.id }]
          : []),
        { event: "login_failed", userId: session?.id ?? null },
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

      expect(response.status).toBe(400);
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

const repeatedQuery = [
  "state=secret-state&state=secret-forged-state",
  "code=secret-code&code=secret-other-code",
  "error=secret-error&error=secret-other-error",
];

const malformedRequests = [
  ...repeatedQuery.map((query) => ({ body: undefined, method: "GET", query })),
  ...repeatedQuery.map((query) => ({ body: undefined, method: "POST", query })),
  ...[
    { code: "secret-code", state: ["secret-forged-state"] },
    { code: { value: "secret-code" }, state: "secret-forged-state" },
    ["secret-code"],
  ].map((body) => ({ body: JSON.stringify(body), method: "POST", query: "" })),
];

describe("a malformed request to the callback", () => {
  describe.each(sessions)("$name", ({ ageInDays, signedIn }) => {
    it.each(malformedRequests)(
      "answers 400 to a $method with '$query' $body, with no session and no success",
      async ({ body, method, query }) => {
        const { accessEntries, auditEvents, send, signedInUser } =
          createCallbackApp();
        const cookie = signedIn ? (await signedInUser()).cookie : "";
        vi.setSystemTime(signedInAt.getTime() + ageInDays * dayInMs);

        const response = await send(`${callbackURL}?${query}`, {
          ...(body ? { body } : {}),
          headers: {
            "content-type": "application/json",
            cookie,
            origin: baseURL,
          },
          method,
        });

        expect(response.status).toBe(400);
        expect(response.headers.get("location")).toBeNull();
        expect(response.headers.getSetCookie()).toEqual([]);
        expect(auditEvents.map(({ eventType }) => eventType)).toEqual(
          method === "GET" ? ["google_callback_failed"] : []
        );
        expect(accessEntries.map(({ event }) => event)).toEqual(
          method === "GET" ? ["login_failed"] : []
        );
        const written = serialized([
          auditEvents,
          accessEntries,
          consoleOutput,
          await response.text(),
        ]);
        expect(written).not.toContain("secret-");
      }
    );
  });
});

const otherEmail = "other@example.invalid";

describe("a destination that carries an `error` of its own", () => {
  async function link({
    errorCallbackURL,
    providerEmail,
    target,
  }: {
    errorCallbackURL?: string | undefined;
    providerEmail?: string;
    target: string;
  }) {
    const app = createCallbackApp(providerEmail ? { providerEmail } : {});
    const session = await app.signedInUser();
    const flow = await app.begin("link-social", session.cookie, {
      callbackURL: target,
      errorCallbackURL,
    });
    const callback = await app.get(
      `${callbackURL}?code=secret-code&state=${encodeURIComponent(flow.state)}`,
      flow.cookie
    );
    return {
      events: outcomes(app.auditEvents),
      location: callback.headers.get("location"),
      logged: app.accessEntries.map(({ event }) => event),
      userId: session.id,
    };
  }

  it.each([
    { errorCallbackURL: "/auth-error", target: "/dashboard?error=mine" },
    { errorCallbackURL: undefined, target: "/dashboard?error=mine" },
    { errorCallbackURL: "/auth-error", target: "/dashboard?error=" },
  ])(
    "records a linking to $target as a success, with $errorCallbackURL for errors",
    async ({ errorCallbackURL, target }) => {
      const result = await link({ errorCallbackURL, target });

      expect(result.location).toBe(target);
      expect(result.logged).toEqual([]);
      expect(result.events).toEqual([
        {
          actorId: result.userId,
          errorCode: null,
          eventType: "google_callback_succeeded",
        },
      ]);
    }
  );

  // The last two send the refusal to the very address a success would have gone to.
  it.each([
    {
      errorCallbackURL: "/auth-error",
      refusedTo: "/auth-error?error=email_does_not_match",
      target: "/dashboard?error=mine",
    },
    {
      errorCallbackURL: undefined,
      refusedTo: `${baseURL}/api/auth/error?error=email_does_not_match`,
      target: "/dashboard?error=mine",
    },
    {
      errorCallbackURL: "/dashboard",
      refusedTo: "/dashboard?error=email_does_not_match",
      target: "/dashboard?error=email_does_not_match",
    },
    {
      errorCallbackURL: "/dashboard?tab=1",
      refusedTo: "/dashboard?tab=1&error=email_does_not_match",
      target: "/dashboard?tab=1&error=email_does_not_match",
    },
  ])(
    "records a refused linking to $target as a failure, with $errorCallbackURL for errors",
    async ({ errorCallbackURL, refusedTo, target }) => {
      const result = await link({
        errorCallbackURL,
        providerEmail: otherEmail,
        target,
      });

      expect(result.location?.split("&error_description=")[0]).toBe(refusedTo);
      expect(result.logged).toEqual(["login_failed"]);
      expect(result.events).toEqual([
        {
          actorId: result.userId,
          errorCode: "callback_failed",
          eventType: "google_callback_failed",
        },
      ]);
    }
  );

  // This failure goes to the default error page, not to the `errorURL` of the flow.
  it("records a failed account lookup as a failure", async () => {
    const { auditEvents, begin, breakAccountTable, get } = createCallbackApp();
    const flow = await begin("sign-in/social", "", {
      callbackURL: "/dashboard?error=mine",
      errorCallbackURL: "/auth-error",
    });
    breakAccountTable();

    const callback = await get(
      `${callbackURL}?code=secret-code&state=${encodeURIComponent(flow.state)}`,
      flow.cookie
    );

    expect(callback.headers.get("location")).toBe(
      `${baseURL}/api/auth/error?error=internal_server_error`
    );
    expect(auditEvents.map(({ eventType }) => eventType)).toEqual([
      "google_callback_failed",
    ]);
  });

  it.each([
    { name: "a forged state", query: "code=secret-code&state=forged" },
    { name: "a refusal by Google", query: "error=access_denied" },
  ])(
    "records $name as a failure after a linking was started",
    async ({ query }) => {
      const { auditEvents, begin, get, signedInUser } = createCallbackApp();
      const session = await signedInUser();
      const flow = await begin("link-social", session.cookie, {
        callbackURL: "/dashboard?error=mine",
      });
      const state = query.includes("state=")
        ? ""
        : `&state=${encodeURIComponent(flow.state)}`;

      await get(`${callbackURL}?${query}${state}`, flow.cookie);

      expect(auditEvents.map(({ eventType }) => eventType)).toEqual([
        "google_callback_failed",
      ]);
    }
  );
});

// Better Auth reads the callback's `error` by its truthiness: an empty one is no error from Google.
describe("a Google callback with an empty `error`", () => {
  function callbackWith(state: string, error?: string): string {
    const query = new URLSearchParams({
      code: "secret-code",
      state,
      ...(error === undefined ? {} : { error }),
    });
    return `${callbackURL}?${query}`;
  }

  function cookieNames(response: Response): string[] {
    return response.headers
      .getSetCookie()
      .map((value) => value.slice(0, value.indexOf("=")))
      .sort();
  }

  async function signIn(error: string | undefined) {
    const app = createCallbackApp();
    const flow = await app.begin("sign-in/social");
    const response = await app.get(
      callbackWith(flow.state, error),
      flow.cookie
    );
    return { app, flow, response };
  }

  it("answers the sign-in as it does without the parameter, and records a success", async () => {
    const plain = await signIn(undefined);
    const { app, flow, response } = await signIn("");

    expect(response.status).toBe(plain.response.status);
    expect(response.headers.get("location")).toBe("/dashboard");
    expect(cookieNames(response)).toEqual(cookieNames(plain.response));
    const session = await app.get(
      "/api/auth/get-session",
      cookiesOf(response.headers)
    );
    const { user } = (await session.json()) as { user: { id: string } };
    expect(outcomes(app.auditEvents)).toEqual([
      {
        actorId: user.id,
        errorCode: null,
        eventType: "google_callback_succeeded",
      },
    ]);
    expect(app.accessEntries.map(({ event }) => event)).not.toContain(
      "login_failed"
    );
    const written = serialized([
      app.auditEvents,
      app.accessEntries,
      consoleOutput,
    ]);
    expect(written).not.toContain("secret-code");
    expect(written).not.toContain(flow.state);
  });

  it("records an account linking as a success of the signed-in user", async () => {
    const { accessEntries, auditEvents, begin, get, signedInUser } =
      createCallbackApp();
    const session = await signedInUser();
    const flow = await begin("link-social", session.cookie);

    const response = await get(callbackWith(flow.state, ""), flow.cookie);

    expect(response.headers.get("location")).toBe("/dashboard");
    expect(accessEntries).toEqual([]);
    expect(outcomes(auditEvents)).toEqual([
      {
        actorId: session.id,
        errorCode: null,
        eventType: "google_callback_succeeded",
      },
    ]);
  });

  it("records a success after a POST relayed it to the GET", async () => {
    const { accessEntries, auditEvents, begin, get, post } =
      createCallbackApp();
    const flow = await begin("sign-in/social");

    const relay = await post(
      { body: { code: "secret-code", error: "", state: flow.state } },
      flow.cookie
    );
    const target = relayTarget(relay);
    await get(target, flow.cookie);

    expect(new URL(target).searchParams.get("error")).toBe("");
    expect(auditEvents.map(({ eventType }) => eventType)).toEqual([
      "google_callback_succeeded",
    ]);
    expect(accessEntries.map(({ event }) => event)).not.toContain(
      "login_failed"
    );
  });

  describe.each(sessions)("$name", ({ ageInDays, signedIn }) => {
    it.each([
      { name: "no state", query: "code=secret-code&error=" },
      { name: "a forged state", query: "code=secret-code&error=&state=forged" },
    ])(
      "stays a failure of the callback, not of the provider, with $name",
      async ({ query }) => {
        const { accessEntries, auditEvents, get, signedInUser } =
          createCallbackApp();
        const session = signedIn ? await signedInUser() : undefined;
        vi.setSystemTime(signedInAt.getTime() + ageInDays * dayInMs);

        await get(`${callbackURL}?${query}`, session?.cookie ?? "");

        expect(outcomes(auditEvents)).toEqual([
          {
            actorId: session?.id ?? null,
            errorCode: "invalid_callback",
            eventType: "google_callback_failed",
          },
        ]);
        expect(
          accessEntries.filter(({ event }) => event === "login_failed")
        ).toHaveLength(1);
      }
    );
  });

  it("keeps provider_error for a filled `error` on a state that would have signed in", async () => {
    const { accessEntries, auditEvents, begin, get } = createCallbackApp();
    const flow = await begin("sign-in/social");

    const response = await get(
      callbackWith(flow.state, "access_denied"),
      flow.cookie
    );

    expect(response.headers.get("location")).toBe(
      "/auth-error?error=access_denied"
    );
    expect(outcomes(auditEvents)).toEqual([
      {
        actorId: null,
        errorCode: "provider_error",
        eventType: "google_callback_failed",
      },
    ]);
    expect(accessEntries.map(({ event }) => event)).toEqual(["login_failed"]);
  });
});
