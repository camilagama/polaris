import { describe, expect, it } from "vitest";
import { formatRange } from "./date-values";

describe("formatRange quando só o fim cai em outro ano", () => {
  it("escreve o ano nas duas pontas", () => {
    expect(
      formatRange({ from: "2026-12-20", to: "2027-01-05" }, "2026-12-23")
    ).toBe("20/12/2026 a 05/01/2027");
  });
});
