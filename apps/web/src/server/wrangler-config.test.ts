import { describe, expect, it } from "vitest";
import {
  namesAndValuesOf,
  parseWranglerConfig,
  varsOf,
} from "./wrangler-config.testing";

describe("varsOf", () => {
  const top = `"vars": { "FLAG": "local" }`;

  it.each([
    ["no env block at all", `{ ${top} }`],
    ["no block of that environment", `{ ${top}, "env": {} }`],
    ["a block without vars", `{ ${top}, "env": { "production": {} } }`],
  ])(
    "gives an environment with %s no vars, never the top level ones",
    (_case, text) => {
      expect(varsOf(parseWranglerConfig(text), "production")).toStrictEqual({});
    }
  );

  it("gives a top level without vars an empty record", () => {
    expect(varsOf(parseWranglerConfig("{}"))).toStrictEqual({});
  });
});

describe("namesAndValuesOf", () => {
  it("lists the strings inside arrays, without the positions as names", () => {
    expect(
      namesAndValuesOf({ secrets: { required: ["FIRST", "SECOND"] } })
    ).toStrictEqual(["secrets", "required", "FIRST", "SECOND"]);
  });

  it("flattens nested arrays and the objects inside them, so each item is a string", () => {
    expect(namesAndValuesOf([["a"], [{ name: "b" }]])).toStrictEqual([
      "a",
      "name",
      "b",
    ]);
  });

  it("keeps the key and lists no value for null, numbers and booleans", () => {
    expect(
      namesAndValuesOf({ enabled: true, limit: 60, nothing: null, off: false })
    ).toStrictEqual(["enabled", "limit", "nothing", "off"]);
  });
});
