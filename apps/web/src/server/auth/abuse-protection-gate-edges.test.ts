import { describe, expect, it, vi } from "vitest";
import type { WorkerBindings } from "../environment";
import {
  abuseProtectionConfigured,
  isAuthAbuseProtectionApplicable,
  protectAuthRequest,
} from "./abuse-protection";

const baseURL = "https://app.example.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function limiter(success = true) {
  return { limit: vi.fn(async (_options: { key: string }) => ({ success })) };
}

function bindingsWith(overrides: Partial<WorkerBindings> = {}) {
  return {
    AUTH_ABUSE_PROTECTION_ENABLED: "true",
    AUTH_EMAIL_RATE_LIMITER: limiter(),
    AUTH_RATE_LIMITER: limiter(),
    BETTER_AUTH_BASE_URL: baseURL,
    BETTER_AUTH_SECRET: "test-only-better-auth-secret-32-bytes",
    TURNSTILE_SECRET_KEY: "test-only-turnstile-secret",
    ...overrides,
  } as WorkerBindings;
}

function request(path: string, method = "POST", token?: string): Request {
  const headers = new Headers({ "cf-connecting-ip": "203.0.113.17" });
  if (token) {
    headers.set("x-turnstile-token", token);
  }
  return new Request(`${baseURL}${path}`, { headers, method });
}

function siteverify(action: string) {
  return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    Response.json({ action, hostname: "app.example.com", success: true })
  );
}

describe("which requests the challenge applies to", () => {
  it("leaves a GET to a protected path alone: it is not challenged, limited or sent to Siteverify", async () => {
    const fetcher = siteverify("login");
    const bindings = bindingsWith();
    const get = request("/api/auth/sign-in/email", "GET", "token");

    expect(isAuthAbuseProtectionApplicable(get)).toBe(false);
    expect(
      await protectAuthRequest(get, bindings, "r", fetcher)
    ).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
    expect(bindings.AUTH_RATE_LIMITER?.limit).not.toHaveBeenCalled();
  });

  it.each([
    "/api/auth/sign-in/email-otp",
    "/api/auth/sign-up/email/confirm",
    "/api/auth/reset-password/abc123",
    "/api/auth/x/request-password-reset/y",
  ])(
    "does not treat %s as a protected action: only a path that ends with one counts",
    async (path) => {
      const fetcher = siteverify("login");
      const post = request(path, "POST", "token");

      expect(isAuthAbuseProtectionApplicable(post)).toBe(false);
      expect(
        await protectAuthRequest(post, bindingsWith(), "r", fetcher)
      ).toBeUndefined();
      expect(fetcher).not.toHaveBeenCalled();
    }
  );
});

describe("the flag that turns the challenge on", () => {
  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["a number", "1"],
    ["another case", "TRUE"],
  ])(
    "is off when it is %s, even with everything else set",
    async (_label, flag) => {
      const bindings = Object.assign(bindingsWith(), {
        AUTH_ABUSE_PROTECTION_ENABLED: flag,
      });
      const fetcher = siteverify("login");

      const refusal = await protectAuthRequest(
        request("/api/auth/sign-in/email", "POST", "token"),
        bindings,
        "r",
        fetcher
      );

      expect(refusal?.status).toBe(503);
      expect(await refusal?.json()).toMatchObject({
        error: { code: "auth_abuse_protection_unavailable" },
      });
      expect(fetcher).not.toHaveBeenCalled();
      expect(abuseProtectionConfigured(bindings)).toBe(false);
    }
  );

  it("is on only with the exact text true", () => {
    expect(abuseProtectionConfigured(bindingsWith())).toBe(true);
  });
});

describe("the call to Siteverify", () => {
  it("carries an idempotency key of its own on each call, so a retry of one token is not answered from another call's result", async () => {
    const fetcher = siteverify("login");

    const call = () =>
      protectAuthRequest(
        request("/api/auth/sign-in/email", "POST", "single-use-token"),
        bindingsWith(),
        "r",
        fetcher
      );
    await Promise.all([call(), call()]);

    const keys = fetcher.mock.calls.map(([, init]) =>
      new URLSearchParams(String(init?.body)).get("idempotency_key")
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(UUID);
    expect(keys[1]).toMatch(UUID);
    expect(keys[0]).not.toBe(keys[1]);
  });
});
