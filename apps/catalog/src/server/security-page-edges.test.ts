import { createCspNonce, securityHeaders } from "@polaris/http-security";
import { describe, expect, it } from "vitest";
import { secureResponse } from "./security";

const nonce = createCspNonce();

const page = (headers: Record<string, string> = {}) =>
  new Response("<html></html>", {
    headers: { "Content-Type": "text/html; charset=utf-8", ...headers },
  });

describe("the headers of a page whose route asked for something weaker", () => {
  it.each(["no-cache", "public, no-cache", "max-age=5"])(
    "keeps it out of shared caches when the route asked for %s",
    (asked) => {
      const response = secureResponse(page({ "Cache-Control": asked }), nonce);

      expect(response.headers.get("Cache-Control")).toBe("private, no-cache");
    }
  );

  it("treats a media type written in capitals as the page it is", () => {
    const response = secureResponse(
      page({
        "Cache-Control": "public, max-age=60",
        "Content-Type": "Text/HTML; charset=utf-8",
      }),
      nonce
    );

    expect(response.headers.get("Content-Security-Policy")).toContain(
      `'nonce-${nonce}'`
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-cache");
  });

  it("replaces a header the route had set, never adding to it", () => {
    const response = secureResponse(
      page({
        "Referrer-Policy": "unsafe-url",
        "X-Frame-Options": "SAMEORIGIN",
      }),
      nonce
    );
    const policy = securityHeaders("public-document", { nonce });

    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect(response.headers.get("Referrer-Policy")).toBe(
      policy["Referrer-Policy"]
    );
  });
});
