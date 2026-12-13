import { describe, expect, it } from "vitest";

import { isUuid } from "./uuid";

const withVersion = (version: string) =>
  `3f2b8c1e-5a4d-${version}b7e-9c1a-0d2e4f6a8b10`;

describe("the versions of a uuid that isUuid takes", () => {
  it("takes the first and the last version of the range, 1 and 8", () => {
    expect(isUuid(withVersion("1"))).toBe(true);
    expect(isUuid(withVersion("8"))).toBe(true);
  });

  it("refuses the versions just outside the range, 0 and 9", () => {
    expect(isUuid(withVersion("0"))).toBe(false);
    expect(isUuid(withVersion("9"))).toBe(false);
  });
});
