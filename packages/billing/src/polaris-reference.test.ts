import { describe, expect, it } from "vitest";
import { newPolarisReference } from "./polaris-reference";

const UUID = "0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b";

describe("newPolarisReference", () => {
  it("writes the UUID in lower case behind the pol_ prefix", () => {
    expect(newPolarisReference(UUID)).toBe(`pol_${UUID}`);
    expect(newPolarisReference(UUID.toUpperCase())).toBe(`pol_${UUID}`);
  });

  it.each([
    ["an empty text", ""],
    ["a text that is no UUID", "not-a-uuid"],
    ["text before a reference", `x pol_${UUID}`],
    ["text after the UUID", `${UUID}x`],
    ["a short first group", "0f1e2d3-4b5a-4978-8a6b-5c4d3e2f1a0b"],
    ["a short second group", "0f1e2d3c-4b5-4978-8a6b-5c4d3e2f1a0b"],
    ["a short last group", "0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0"],
    ["a UUID that is not version 4", "0f1e2d3c-4b5a-1978-8a6b-5c4d3e2f1a0b"],
    ["a UUID of another variant", "0f1e2d3c-4b5a-4978-ca6b-5c4d3e2f1a0b"],
  ])("refuses %s", (_name, uuid) => {
    expect(() => newPolarisReference(uuid)).toThrow(TypeError);
    expect(() => newPolarisReference(uuid)).toThrow("invalid_reference_uuid");
  });
});
