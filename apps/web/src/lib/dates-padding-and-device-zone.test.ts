import { afterEach, describe, expect, it, vi } from "vitest";
import { calendarDayInTimezone, clockPartsInTimezone } from "./dates";

const singleDigitDay = new Date("2026-03-05T12:00:00.000Z");
const lateInUtc = new Date("2026-03-05T20:30:00.000Z");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("calendarDayInTimezone padding", () => {
  it("writes a single-digit day and month with a leading zero", () => {
    expect(calendarDayInTimezone(singleDigitDay, "UTC")).toBe("2026-03-05");
  });
});

describe("clockPartsInTimezone padding", () => {
  it("writes a single-digit day and month with a leading zero", () => {
    expect(clockPartsInTimezone(singleDigitDay, "UTC")).toEqual({
      date: "05/03/2026",
      time: "12:00",
    });
  });
});

describe("the device zone as the fallback", () => {
  it("takes the calendar day of the device for a null or unknown zone", () => {
    vi.stubEnv("TZ", "Asia/Tokyo");
    expect(calendarDayInTimezone(lateInUtc, null)).toBe("2026-03-06");
    expect(calendarDayInTimezone(lateInUtc, "Not/AZone")).toBe("2026-03-06");
  });

  it("takes the date and time of the device for a null or unknown zone", () => {
    vi.stubEnv("TZ", "Asia/Tokyo");
    const expected = { date: "06/03/2026", time: "05:30" };
    expect(clockPartsInTimezone(lateInUtc, null)).toEqual(expected);
    expect(clockPartsInTimezone(lateInUtc, "Not/AZone")).toEqual(expected);
  });
});
