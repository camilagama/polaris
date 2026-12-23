import { describe, expect, it } from "vitest";

import { clientErrorEventSchema } from "./client-error";

const base = {
  errorName: "Error",
  kind: "error",
  routeId: "home",
  v: 1,
} as const;

const accepts = (extra: Record<string, unknown>) =>
  clientErrorEventSchema.safeParse({ ...base, ...extra }).success;

const FRAME = "index-AbCd1234.js:1:1";

describe("the closed lists the server takes", () => {
  // Literal words: an installed app of an older build still sends them.
  it.each(["boundary", "chunk", "error", "rejection"])(
    "takes the kind %s",
    (kind) => {
      expect(accepts({ kind })).toBe(true);
    }
  );

  it.each([
    "BAD_GATEWAY",
    "BAD_REQUEST",
    "CLIENT_CLOSED_REQUEST",
    "CONFLICT",
    "FORBIDDEN",
    "GATEWAY_TIMEOUT",
    "INTERNAL_SERVER_ERROR",
    "METHOD_NOT_SUPPORTED",
    "NOT_ACCEPTABLE",
    "NOT_FOUND",
    "NOT_IMPLEMENTED",
    "OTHER",
    "PAYLOAD_TOO_LARGE",
    "PRECONDITION_FAILED",
    "SERVICE_UNAVAILABLE",
    "TIMEOUT",
    "TOO_MANY_REQUESTS",
    "UNAUTHORIZED",
    "UNPROCESSABLE_CONTENT",
    "UNSUPPORTED_MEDIA_TYPE",
  ])("takes the code %s", (code) => {
    expect(accepts({ code })).toBe(true);
  });

  it.each([
    ["kind", "maria@loja.com"],
    ["errorName", "Maria nao tem estoque"],
    ["code", "maria@loja.com"],
    ["routeId", "sale-detail/8f14e45f"],
    ["release", "maria@loja.com"],
  ])("refuses a text outside the list or the pattern in %s", (key, value) => {
    expect(accepts({ [key]: value })).toBe(false);
  });

  it.each([0, 2])("refuses the version %s", (v) => {
    expect(accepts({ v })).toBe(false);
  });
});

describe("the frames the server takes", () => {
  it("takes three frames and refuses four", () => {
    expect(accepts({ frames: [FRAME, FRAME, FRAME] })).toBe(true);
    expect(accepts({ frames: [FRAME, FRAME, FRAME, FRAME] })).toBe(false);
  });

  it("takes the longest frame of the pattern, 64 characters of name and 7 digits of line and column", () => {
    const frame = `${"a".repeat(64)}-AbCd1234.js:9999999:9999999`;

    expect(accepts({ frames: [frame] })).toBe(true);
  });

  it("refuses a hash of 9 characters", () => {
    expect(accepts({ frames: ["index-AbCd12345.js:1:1"] })).toBe(false);
  });

  it("refuses a frame without the dot of the extension", () => {
    expect(accepts({ frames: ["index-AbCd1234_js:1:1"] })).toBe(false);
  });
});
