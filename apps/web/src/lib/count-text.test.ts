import { describe, expect, it } from "vitest";
import { countText } from "./count-text";

describe("countText", () => {
  it("usa o plural no zero", () => {
    expect(countText(0, "alteração", "alterações")).toBe("0 alterações");
  });

  it("usa o singular no um", () => {
    expect(countText(1, "alteração", "alterações")).toBe("1 alteração");
  });

  it("usa o plural acima de um", () => {
    expect(countText(2, "alteração", "alterações")).toBe("2 alterações");
  });
});
