import { describe, expect, it } from "vitest";

import { isUuid } from "./uuid";

const uuid = "3f2b8c1e-5a4d-4b7e-9c1a-0d2e4f6a8b10";

describe("the shape isUuid takes", () => {
  it.each([
    ["a first group one digit longer", `a${uuid}`],
    ["a second group one digit shorter", uuid.replace("-5a4d-", "-5a4-")],
    ["a last group one digit longer", `${uuid}a`],
    ["a last group one digit shorter", uuid.slice(0, -1)],
    ["a letter that is not hexadecimal", `g${uuid.slice(1)}`],
  ])("refuses %s", (_what, value) => {
    expect(isUuid(value)).toBe(false);
  });

  it.each([
    ["a list holding one", [uuid]],
    ["an object that prints as one", { toString: (): string => uuid }],
  ])("refuses %s, which is not a string", (_what, value) => {
    expect(isUuid(value)).toBe(false);
  });
});
