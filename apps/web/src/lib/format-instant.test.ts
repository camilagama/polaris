import { describe, expect, it } from "vitest";
import { formatInstant } from "./format";

describe("formatInstant", () => {
  const instant = "2026-10-14T12:00:00.000Z";

  it("writes date, a comma, a no-break space and the time in the zone it is given", () => {
    expect(formatInstant(instant, "America/Sao_Paulo")).toBe(
      "14/10/2026,\u00a009:00"
    );
    expect(formatInstant(instant, "UTC")).toBe("14/10/2026,\u00a012:00");
  });

  it("writes midnight as 00:00 on the day the zone is living", () => {
    expect(formatInstant("2026-10-14T03:00:00.000Z", "America/Sao_Paulo")).toBe(
      "14/10/2026,\u00a000:00"
    );
  });

  it("moves the date with the zone when the instant crosses midnight", () => {
    const crossing = "2026-10-15T01:30:00.000Z";
    expect(formatInstant(crossing, "America/Sao_Paulo")).toBe(
      "14/10/2026,\u00a022:30"
    );
    expect(formatInstant(crossing, "UTC")).toBe("15/10/2026,\u00a001:30");
  });

  it("holds the comma and the time with a no-break space, never a plain one", () => {
    const text = formatInstant(instant, "America/Sao_Paulo");
    expect(text.charCodeAt(text.indexOf(",") + 1)).toBe(0xa0);
    expect(text).not.toContain(", ");
  });

  it("writes the same form in the device zone without one", () => {
    expect(formatInstant(new Date(2026, 9, 14, 9, 0).toISOString())).toBe(
      "14/10/2026,\u00a009:00"
    );
    expect(formatInstant(instant, null)).toBe(formatInstant(instant));
  });

  it("falls back to the device zone for a zone it does not know", () => {
    expect(formatInstant(instant, "Nowhere/Land")).toBe(formatInstant(instant));
  });

  it("returns what it was given when it is not an instant", () => {
    expect(formatInstant("ontem", "UTC")).toBe("ontem");
    expect(formatInstant("ontem")).toBe("ontem");
  });
});
