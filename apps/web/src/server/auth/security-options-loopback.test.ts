import { describe, expect, it } from "vitest";
import {
  betterAuthSecurityOptions,
  isLoopbackBaseURL,
  sessionCookieName,
} from "./security-options";

describe("isLoopbackBaseURL", () => {
  it.each([
    "http://localhost:8787",
    "http://127.0.0.1:8787",
    "http://[::1]:8787",
    "http://app.localhost:8787",
  ])("accepts %s", (baseURL) => {
    expect(isLoopbackBaseURL(baseURL)).toBe(true);
  });

  it.each([
    "http://[::2]:8787",
    "http://foo.localhos",
    "http://foo.localhost.example.com",
    "http://example.com",
  ])("refuses %s", (baseURL) => {
    expect(isLoopbackBaseURL(baseURL)).toBe(false);
  });

  it("refuses a base URL that is missing or is not a URL", () => {
    expect(isLoopbackBaseURL(undefined)).toBe(false);
    expect(isLoopbackBaseURL("")).toBe(false);
    expect(isLoopbackBaseURL("not a url")).toBe(false);
  });
});

describe("plain HTTP in the security options", () => {
  it("is accepted for the IPv6 loopback and refused for another IPv6 address", () => {
    expect(() => betterAuthSecurityOptions("http://[::1]:8787")).not.toThrow();
    expect(() => betterAuthSecurityOptions("http://[::2]:8787")).toThrow(
      "auth_base_url_must_be_https"
    );
  });

  it("is refused for a host that only ends like a loopback one", () => {
    expect(() => betterAuthSecurityOptions("http://foo.localhos")).toThrow(
      "auth_base_url_must_be_https"
    );
  });
});

describe("sessionCookieName", () => {
  it("is the plain name for a loopback HTTP base URL", () => {
    expect(sessionCookieName("http://localhost:8787")).toBe(
      "better-auth.session_token"
    );
  });
});
