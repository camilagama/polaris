import { describe, expect, it } from "vitest";
import { describedByIds } from "./described-by";

describe("describedByIds with one id", () => {
  it("keeps a lone id, however short", () => {
    expect(describedByIds("hint")).toBe("hint");
    expect(describedByIds("a")).toBe("a");
  });

  it("keeps the one id left after the empty values go", () => {
    expect(describedByIds(false, "e", null, undefined)).toBe("e");
  });
});
