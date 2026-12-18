import { describe, expect, it } from "vitest";

import { type NewestRead, overtakenResult } from "./newest-read";

describe("overtakenResult", () => {
  const newest: NewestRead = { promise: Promise.resolve(false), token: 2 };

  it("ends quietly once the screen is gone", () => {
    expect(overtakenResult(newest, 1, false)).toBe(true);
  });

  it("ends quietly when no newer read took over", () => {
    expect(overtakenResult(null, 1, true)).toBe(true);
  });

  it("ends quietly when the read is the newest one", () => {
    expect(overtakenResult(newest, 2, true)).toBe(true);
  });

  it("answers with the newer read's promise when overtaken", () => {
    expect(overtakenResult(newest, 1, true)).toBe(newest.promise);
  });
});
