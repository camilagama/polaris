import { describe, expect, it } from "vitest";
import { formatInstantDay } from "@/lib/format";
import { formatLastSeen } from "./devices-model";

const NOW = new Date(2026, 9, 14, 15, 0);
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 9, day, hour, minute).toISOString();

describe("formatLastSeen", () => {
  it("writes today and yesterday with the hour of the device zone", () => {
    expect(formatLastSeen(at(14, 14, 5), NOW)).toBe("hoje, 14:05");
    expect(formatLastSeen(at(13, 7), NOW)).toBe("ontem, 07:00");
  });

  it("counts the days up to a week and then gives the date, never the hour", () => {
    expect(formatLastSeen(at(11, 9), NOW)).toBe("há 3 dias");
    expect(formatLastSeen(at(8, 9), NOW)).toBe("há 6 dias");
    expect(formatLastSeen(at(7, 9), NOW)).toBe("em 07/10/2026");
  });

  it("changes the day at the midnight of the device, not after 24 hours", () => {
    const lateNow = new Date(2026, 9, 14, 0, 30);
    expect(formatLastSeen(at(13, 23, 50), lateNow)).toBe("ontem, 23:50");
  });

  it("shows a value that is no instant as it came", () => {
    expect(formatLastSeen("sem data", NOW)).toBe("sem data");
    expect(formatInstantDay("sem data")).toBe("sem data");
  });
});

describe("formatInstantDay", () => {
  it("keeps the day and drops the time", () => {
    expect(formatInstantDay(at(1, 9))).toBe("01/10/2026");
  });
});
