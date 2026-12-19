import { describe, expect, it } from "vitest";
import {
  formatBrlAmount,
  formatBrlCents,
  formatCalendarDate,
  formatFileSize,
  formatLocalTime,
  formatQuantity,
} from "./format";

const wholeKilobytes = /^\d+ KB$/;

describe("formatFileSize", () => {
  it("writes sizes in KB under a megabyte and in MB with a comma above", () => {
    expect(formatFileSize(300)).toBe("1 KB");
    expect(formatFileSize(40_000)).toBe("40 KB");
    expect(formatFileSize(400_000)).toBe("400 KB");
    expect(formatFileSize(820_400)).toBe("820 KB");
    expect(formatFileSize(999_499)).toBe("999 KB");
    expect(formatFileSize(1_200_000)).toBe("1,2 MB");
    expect(formatFileSize(16_777_216)).toBe("16,8 MB");
  });

  it("moves to MB when the KB figure would round to 1000", () => {
    expect(formatFileSize(999_500)).toBe("1,0 MB");
    expect(formatFileSize(999_999)).toBe("1,0 MB");
    expect(formatFileSize(1_000_000)).toBe("1,0 MB");
  });

  it("never writes 1000 KB", () => {
    for (let bytes = 999_000; bytes <= 1_001_000; bytes += 1) {
      expect(formatFileSize(bytes)).not.toBe("1000 KB");
    }
  });

  it("never writes 0,0 MB", () => {
    for (const bytes of [0, 1, 49_999, 999_499]) {
      expect(formatFileSize(bytes)).toMatch(wholeKilobytes);
    }
  });
});

describe("formatQuantity", () => {
  it("groups a number by thousands", () => {
    expect(formatQuantity(12_345)).toBe("12.345");
    expect(formatQuantity(999)).toBe("999");
  });

  it("keeps every digit of a bigint above the safe integer", () => {
    expect(formatQuantity(999_999_999_999_999_999n)).toBe(
      "999.999.999.999.999.999"
    );
    expect(formatQuantity(0n)).toBe("0");
  });
});

describe("formatLocalTime", () => {
  it("writes the hour and minute of the instant on the device", () => {
    const instant = new Date(2026, 9, 14, 9, 5).toISOString();
    expect(formatLocalTime(instant)).toBe("09:05");
  });

  it("gives an empty text, not the input, when the instant is unreadable", () => {
    expect(formatLocalTime("not-an-instant")).toBe("");
    expect(formatLocalTime("")).toBe("");
  });
});

describe("formatCalendarDate", () => {
  it("writes day, month and year, and gives back a text that is not a full date", () => {
    expect(formatCalendarDate("2026-12-05")).toBe("05/12/2026");
    expect(formatCalendarDate("2026-12")).toBe("2026-12");
    expect(formatCalendarDate("2026--05")).toBe("2026--05");
    expect(formatCalendarDate("-12-05")).toBe("-12-05");
    expect(formatCalendarDate("")).toBe("");
  });
});

describe("formatBrlAmount and formatBrlCents with spaces around the amount", () => {
  it("ignores the spaces and still writes the amount", () => {
    expect(formatBrlAmount(" 12.5 ")).toBe("R$ 12,50");
    expect(formatBrlAmount("-6.35\n")).toBe("−R$ 6,35");
    expect(formatBrlCents("\t19.395 ")).toBe("R$ 19,40");
  });

  it("gives back a text that is not an amount, spaces included", () => {
    expect(formatBrlAmount(" 1 2 ")).toBe(" 1 2 ");
    expect(formatBrlCents("12,5")).toBe("12,5");
  });
});
