import { describe, expect, it } from "vitest";
import { formatCalendarDateTime } from "./format";

describe("formatCalendarDateTime", () => {
  it("writes the day, a comma, a no-break space and the time of the instant", () => {
    const instant = new Date(2026, 9, 14, 9, 0).toISOString();
    const text = formatCalendarDateTime("2026-10-14", instant);
    expect(text).toBe("14/10/2026, 09:00");
    expect(text.charCodeAt(text.indexOf(",") + 1)).toBe(0xa0);
    expect(text).not.toContain(", ");
  });

  it("keeps the day it was given when the instant is on another day", () => {
    const instant = new Date(2026, 9, 20, 23, 59).toISOString();
    expect(formatCalendarDateTime("2026-10-14", instant)).toBe(
      "14/10/2026, 23:59"
    );
  });

  it("leaves the day alone when the instant is unreadable", () => {
    expect(formatCalendarDateTime("2026-10-14", "ontem")).toBe("14/10/2026");
  });
});
