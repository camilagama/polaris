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

const frame = (name: string, line = "1", column = "1") =>
  `${name}-AbCd1234.js:${line}:${column}`;

describe("the HTTP status of a client error", () => {
  it("takes the first and the last error status, 400 and 599", () => {
    expect(accepts({ status: 400 })).toBe(true);
    expect(accepts({ status: 599 })).toBe(true);
  });

  it("refuses the numbers just outside, 399 and 600, and a status that is not whole", () => {
    expect(accepts({ status: 399 })).toBe(false);
    expect(accepts({ status: 600 })).toBe(false);
    expect(accepts({ status: 500.5 })).toBe(false);
  });
});

describe("the frames of a client error", () => {
  it("takes a chunk name of 1 to 64 characters", () => {
    expect(accepts({ frames: [frame("a")] })).toBe(true);
    expect(accepts({ frames: [frame("a".repeat(64))] })).toBe(true);
  });

  it("refuses a chunk name of 65 characters and an empty one", () => {
    expect(accepts({ frames: [frame("a".repeat(65))] })).toBe(false);
    expect(accepts({ frames: [frame("")] })).toBe(false);
  });

  it("takes the underscore and the digits of the Vite chunk names, 0 to 9, in the name and in the hash", () => {
    expect(accepts({ frames: [frame("index_0123456789")] })).toBe(true);
    expect(accepts({ frames: ["index-ab_c9_9_.js:1:1"] })).toBe(true);
  });

  it("takes a line and a column of 7 digits and refuses 8", () => {
    expect(accepts({ frames: [frame("index", "9999999", "9999999")] })).toBe(
      true
    );
    expect(accepts({ frames: [frame("index", "99999999", "1")] })).toBe(false);
    expect(accepts({ frames: [frame("index", "1", "99999999")] })).toBe(false);
  });
});
