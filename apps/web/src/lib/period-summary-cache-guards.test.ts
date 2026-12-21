import { describe, expect, it } from "vitest";
import { isDate, isInstant, isMoney, isPercent } from "./period-summary-cache";

describe("a date the Início cache accepts", () => {
  it.each(["0001-01-01", "2026-10-18", "2028-02-29", "2026-12-31"])(
    "accepts %s",
    (value) => {
      expect(isDate(value)).toBe(true);
    }
  );

  it.each([
    "0000-01-01",
    "2026-02-30",
    "2026-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-10-32",
  ])("refuses %s, not a real date", (value) => {
    expect(isDate(value)).toBe(false);
  });

  it.each(["2026-1-5", "2026-10-18T00:00"])(
    "refuses %s, not written as YYYY-MM-DD",
    (value) => {
      expect(isDate(value)).toBe(false);
    }
  );

  it("refuses a number", () => {
    expect(isDate(20_261_001)).toBe(false);
  });
});

describe("money text the Início cache accepts", () => {
  it.each(["0", "0.00", "1234.5", "-5.50", "9".repeat(18)])(
    "accepts %s",
    (value) => {
      expect(isMoney(value)).toBe(true);
    }
  );

  it.each(["1,50", "1.234,50", "R$ 10,00", "1.234", ".5", "", "9".repeat(19)])(
    "refuses %s",
    (value) => {
      expect(isMoney(value)).toBe(false);
    }
  );

  it("refuses a number, even one that prints like money", () => {
    expect(isMoney(12.5)).toBe(false);
  });
});

describe("percent text the Início cache accepts", () => {
  it.each(["12.5", "12.50", "-3", "9".repeat(20)])("accepts %s", (value) => {
    expect(isPercent(value)).toBe(true);
  });

  it.each(["12,5", "12.555", "%", "9".repeat(21)])("refuses %s", (value) => {
    expect(isPercent(value)).toBe(false);
  });

  it("refuses a number, even one that prints like a percent", () => {
    expect(isPercent(12.5)).toBe(false);
  });
});

describe("an instant the Início cache accepts", () => {
  it("accepts an ISO instant and refuses text that is not one, empty text and a number", () => {
    expect(isInstant("2026-12-21T03:00:00.000Z")).toBe(true);
    expect(isInstant("ontem")).toBe(false);
    expect(isInstant("")).toBe(false);
    expect(isInstant(1_798_000_000_000)).toBe(false);
  });
});
