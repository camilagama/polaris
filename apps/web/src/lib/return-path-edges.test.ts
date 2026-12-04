import { describe, expect, it } from "vitest";
import { parseReturnPath } from "./return-path";

describe("the edges of the return path after sign-in", () => {
  it.each([
    ["a unit separator (0x1f)", "/vender%1Fx"],
    ["a delete character (0x7f)", "/vender%7Fx"],
    ["the last C1 control (0x9f)", "/vender%C2%9Fx"],
  ])("refuses a path with %s", (_, path) => {
    expect(parseReturnPath(path)).toBeUndefined();
  });

  it("takes a path encoded twice and refuses one encoded three times", () => {
    expect(parseReturnPath("/produtos%252Fnovo")).toBe("/produtos%252Fnovo");
    expect(parseReturnPath("/produtos%25252Fnovo")).toBeUndefined();
  });
});
