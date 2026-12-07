import { describe, expect, it } from "vitest";
import { formatFileSize, formatLocalTime } from "./format";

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
