import { describe, expect, it, vi } from "vitest";
import type { WorkerBindings } from "../environment";
import {
  isSocialAuthRateLimitApplicable,
  protectAuthRequest,
} from "./abuse-protection";

/**
 * The edges of the Turnstile challenge and of the social sign-in that its sibling test leaves loose: the longest
 * token the challenge reads, an answer of the siteverify that is JSON null, and the requests that count as the
 * start or the callback of the sign-in with Google. The siteverify is a function written by hand and the limiters
 * always let the request in.
 */
const BASE_URL = "https://app.example.com";
const requestId = "challenge-edges";

const limiter = () => ({ limit: vi.fn(async () => ({ success: true })) });

const bindings = {
  AUTH_ABUSE_PROTECTION_ENABLED: "true",
  AUTH_RATE_LIMITER: limiter(),
  BETTER_AUTH_BASE_URL: BASE_URL,
  BETTER_AUTH_SECRET: "test-only-better-auth-secret-32-bytes",
  TURNSTILE_SECRET_KEY: "test-only-turnstile-secret",
} as unknown as WorkerBindings;

const loginRequest = (token: string) =>
  new Request(`${BASE_URL}/api/auth/sign-in/email`, {
    headers: {
      "cf-connecting-ip": "203.0.113.17",
      "x-turnstile-token": token,
    },
    method: "POST",
  });

const siteverifyAnswering = (body: unknown) =>
  vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    Response.json(body)
  );

describe("the token of the challenge", () => {
  it("is read when it has 2048 characters", async () => {
    const siteverify = siteverifyAnswering({
      action: "login",
      hostname: "app.example.com",
      success: true,
    });
    const result = await protectAuthRequest(
      loginRequest("t".repeat(2048)),
      bindings,
      requestId,
      siteverify
    );
    expect(result).toBeUndefined();
    expect(siteverify).toHaveBeenCalledOnce();
  });

  it("is refused with 403, asking nobody, when it has 2049", async () => {
    const siteverify = siteverifyAnswering({ success: true });
    const result = await protectAuthRequest(
      loginRequest("t".repeat(2049)),
      bindings,
      requestId,
      siteverify
    );
    expect(result?.status).toBe(403);
    expect(await result?.json()).toMatchObject({
      error: { code: "auth_challenge_failed" },
    });
    expect(siteverify).not.toHaveBeenCalled();
  });
});

describe("an answer of the siteverify that is JSON null", () => {
  it("makes the challenge unavailable, with 503, instead of failing on a missing field", async () => {
    const result = await protectAuthRequest(
      loginRequest("single-use-token"),
      bindings,
      requestId,
      siteverifyAnswering(null)
    );
    expect(result?.status).toBe(503);
    expect(await result?.json()).toMatchObject({
      error: { code: "auth_challenge_unavailable" },
    });
  });
});

describe("the requests that count as the sign-in with Google", () => {
  const social = (method: string, path: string) =>
    isSocialAuthRateLimitApplicable(
      new Request(`${BASE_URL}${path}`, { method })
    );

  it.each([
    ["the callback, as a GET", "GET", "/api/auth/callback/google", true],
    ["the callback, as a form POST", "POST", "/api/auth/callback/google", true],
    ["the callback, as a PUT", "PUT", "/api/auth/callback/google", false],
    ["the callback, as a DELETE", "DELETE", "/api/auth/callback/google", false],
  ])("%s", (_name, method, path, expected) => {
    expect(social(method, path)).toBe(expected);
  });
});
