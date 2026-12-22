import { describe, expect, it } from "vitest";
import { formatShortInstant } from "./format";

describe("formatShortInstant pads a one-digit month", () => {
  it("writes March as 03, like the two-digit months", () => {
    expect(formatShortInstant(new Date(2026, 2, 5, 9, 5).toISOString())).toBe(
      "05/03,\u00a009:05"
    );
  });

  it("writes January and September as 01 and 09", () => {
    expect(
      formatShortInstant(new Date(2026, 0, 31, 18, 45).toISOString())
    ).toBe("31/01,\u00a018:45");
    expect(formatShortInstant(new Date(2026, 8, 9, 10, 0).toISOString())).toBe(
      "09/09,\u00a010:00"
    );
  });
});
