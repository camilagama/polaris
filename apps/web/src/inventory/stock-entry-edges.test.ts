import { describe, expect, it } from "vitest";
import { stockEntryHref } from "./stock-entry-link";

const VARIANT = "0199c2d0-0000-7000-8000-0000000000b1";

describe("the link from a sale that lacks one unit", () => {
  it("carries that one unit", () => {
    expect(stockEntryHref(VARIANT, 1)).toBe(
      `/inventory?entrada=${VARIANT}&de=venda&quantidade=1`
    );
  });
});
