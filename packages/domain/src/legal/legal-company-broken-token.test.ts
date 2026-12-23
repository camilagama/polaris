import { describe, expect, it } from "vitest";

import { findUnfilledFields } from "./legal-company";

describe("a token opened with no name after it", () => {
  it.each([
    ["at the end of the text", "Fale com {{", ["{{"]],
    ["at the end of a line", "Fale com {{\nsuporte", ["{{"]],
    ["closed at once", "Fale com {{}}.", ["{{}}"]],
  ])("is still reported %s", (_where, text, found) => {
    expect(findUnfilledFields(text)).toEqual(found);
  });
});
