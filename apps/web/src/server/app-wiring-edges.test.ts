import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { ORPCError } from "@orpc/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "./app";
import { testPasswordPepper } from "./auth/password-hash-test-support";
import type { WorkerBindings } from "./environment";
import { createRpcRouter } from "./rpc/router";

const baseURL = "https://polaris.example.invalid";
const secret = "a".repeat(32);

function bindingsWith(overrides: Partial<WorkerBindings> = {}) {
  return {
    AUTH_EMAIL_FROM: "Polaris <no-reply@example.invalid>",
    AUTH_PASSWORD_PEPPER: testPasswordPepper,
    AUTH_RATE_LIMITER: {
      limit: vi.fn(async (_options: { key: string }) => ({ success: true })),
    },
    BETTER_AUTH_BASE_URL: baseURL,
    BETTER_AUTH_SECRET: secret,
    EMAIL_PASSWORD_AUTH_ENABLED: "true",
    HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
    RESEND_API_KEY: "re_test_only",
    ...overrides,
  } as WorkerBindings;
}

function rpcClient(router: ReturnType<typeof createRpcRouter>) {
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, bindingsWith())),
    headers: { origin: baseURL, "x-request-id": "req-wiring-edges-1" },
    method: "POST",
    url: new URL("/rpc", baseURL),
  });
  return createORPCClient(link) as unknown as {
    category: { create: (input: unknown) => Promise<unknown> };
  };
}

function loggedErrorEntry(spy: ReturnType<typeof vi.spyOn>) {
  expect(spy).toHaveBeenCalledOnce();
  return (spy.mock.calls[0] ?? [])[0] as Record<string, unknown>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the log of a server fault of a procedure", () => {
  it("says the method of the call (POST) and the route", async () => {
    const logger = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const client = rpcClient(
      createRpcRouter({
        withTenantRequestContext: () =>
          Promise.reject(Object.assign(new Error("boom"), { code: "57014" })),
      })
    );

    await expect(
      client.category.create({ name: "Camisas", organizationId: "org-1" })
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    expect(loggedErrorEntry(logger)).toMatchObject({
      method: "POST",
      route: "/rpc/category/create",
    });
  });

  it("keeps the code of a server_busy refusal that has no cause behind it, instead of logging no error at all", async () => {
    const logger = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const busy = new ORPCError("SERVICE_UNAVAILABLE", {
      data: { reason: "server_busy" },
      status: 503,
    });
    const client = rpcClient(
      createRpcRouter({ withTenantRequestContext: () => Promise.reject(busy) })
    );

    await expect(
      client.category.create({ name: "Camisas", organizationId: "org-1" })
    ).rejects.toMatchObject({ data: { reason: "server_busy" } });

    expect(loggedErrorEntry(logger)).toMatchObject({
      errorCode: "SERVICE_UNAVAILABLE",
      httpStatus: 503,
    });
  });
});

describe("the route of Better Auth", () => {
  function signInRequest() {
    return {
      body: JSON.stringify({ email: "ana@example.com", password: "x" }),
      headers: {
        "cf-connecting-ip": "203.0.113.50",
        "content-type": "application/json",
        origin: baseURL,
      },
      method: "POST",
    };
  }

  it("does not ask the abuse guard while the password is off: only the password form is guarded", async () => {
    const authAbuseProtector = vi.fn(async () => undefined);
    const authHandler = vi.fn(async (..._args: unknown[]) =>
      Response.json({ handled: true })
    );
    const app = createServerApp({ authAbuseProtector, authHandler });

    const off = await app.request(
      "/api/auth/sign-in/email",
      signInRequest(),
      bindingsWith({ EMAIL_PASSWORD_AUTH_ENABLED: "false" })
    );

    expect(off.status).toBe(200);
    expect(authAbuseProtector).not.toHaveBeenCalled();
    expect(authHandler).toHaveBeenCalledOnce();

    const on = await app.request(
      "/api/auth/sign-in/email",
      signInRequest(),
      bindingsWith()
    );

    expect(on.status).toBe(200);
    expect(authAbuseProtector).toHaveBeenCalledOnce();
  });

  it("hands the handler a runner that keeps background work alive with waitUntil of the request", async () => {
    const waitUntil = vi.fn();
    const background = Promise.resolve("sent");
    const authHandler = vi.fn(
      (
        _request: Request,
        _bindings: WorkerBindings,
        _requestId: string,
        runInBackground?: (promise: Promise<unknown>) => void
      ) => {
        runInBackground?.(background);
        return Promise.resolve(Response.json({ handled: true }));
      }
    );
    const app = createServerApp({
      authAbuseProtector: async () => undefined,
      authHandler,
    });

    const response = await app.request(
      "/api/auth/get-session",
      { headers: { origin: baseURL }, method: "GET" },
      bindingsWith(),
      {
        passThroughOnException: vi.fn(),
        waitUntil,
      } as never
    );

    expect(response.status).toBe(200);
    expect(waitUntil).toHaveBeenCalledExactlyOnceWith(background);
  });
});
