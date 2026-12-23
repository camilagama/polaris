import { describe, expect, it } from "vitest";

import { isUuid } from "./uuid";

const uuid = "3f2b8c1e-5a4d-4b7e-9c1a-0d2e4f6a8b10";

describe("each group of the shape isUuid takes", () => {
  it.each([
    ["a first group one digit shorter", uuid.slice(1)],
    ["a second group one digit longer", uuid.replace("-5a4d-", "-5a4da-")],
    ["a third group one digit shorter", uuid.replace("-4b7e-", "-4b7-")],
    ["a third group one digit longer", uuid.replace("-4b7e-", "-4b7ea-")],
    ["a fourth group one digit shorter", uuid.replace("-9c1a-", "-9c1-")],
    ["a fourth group one digit longer", uuid.replace("-9c1a-", "-9c1aa-")],
    [
      "a second group with a letter that is not hexadecimal",
      uuid.replace("-5a4d-", "-5a4g-"),
    ],
    [
      "a third group with a letter that is not hexadecimal",
      uuid.replace("-4b7e-", "-4b7g-"),
    ],
    [
      "a fourth group with a letter that is not hexadecimal",
      uuid.replace("-9c1a-", "-9c1g-"),
    ],
    [
      "a last group with a letter that is not hexadecimal",
      `${uuid.slice(0, -1)}g`,
    ],
  ])("refuses %s", (_what, value) => {
    expect(isUuid(value)).toBe(false);
  });
});
