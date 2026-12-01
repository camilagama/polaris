import { describe, expect, it } from "vitest";
import { formatDottedInstant } from "./format";

describe("formatDottedInstant", () => {
  it("writes the date, a middle dot and the time, in the device zone", () => {
    expect(formatDottedInstant(new Date(2026, 9, 14, 9, 0).toISOString())).toBe(
      "14/10/2026 · 09:00"
    );
  });

  it("returns what it was given when it is not an instant", () => {
    expect(formatDottedInstant("ontem")).toBe("ontem");
  });
});
