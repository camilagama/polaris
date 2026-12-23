import { describe, expect, it } from "vitest";
import { isSqlState } from "./wide-event";

describe("the classes 53 to 58 of PostgreSQL", () => {
  it.each(["53300", "54000", "55P03", "57P01", "58030"])(
    "accepts the SQLSTATE %s",
    (code) => {
      expect(isSqlState(code)).toBe(true);
    }
  );

  // Appendix A has no class 56: such a code is a provider's
  it.each(["56000", "56P01"])("rejects %s", (code) => {
    expect(isSqlState(code)).toBe(false);
  });
});
