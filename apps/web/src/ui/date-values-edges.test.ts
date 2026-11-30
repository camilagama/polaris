import { describe, expect, it } from "vitest";
import { isWithin, parseIsoDate } from "./date-values";

describe("isWithin: os dois extremos são dias permitidos", () => {
  const min = "2026-10-01";
  const max = "2026-10-15";

  it("o max exato é permitido e o dia seguinte não", () => {
    expect(isWithin("2026-10-15", min, max)).toBe(true);
    expect(isWithin("2026-10-16", min, max)).toBe(false);
  });

  it("o min exato é permitido e o dia anterior não", () => {
    expect(isWithin("2026-10-01", min, max)).toBe(true);
    expect(isWithin("2026-09-30", min, max)).toBe(false);
  });

  it("um extremo ausente não limita aquele lado", () => {
    expect(isWithin("2026-10-15", undefined, max)).toBe(true);
    expect(isWithin("2026-10-16", undefined, max)).toBe(false);
    expect(isWithin("2020-01-01", undefined, max)).toBe(true);
    expect(isWithin("2026-10-01", min, undefined)).toBe(true);
    expect(isWithin("2026-09-30", min, undefined)).toBe(false);
    expect(isWithin("2099-12-31", min, undefined)).toBe(true);
    expect(isWithin("2026-10-15", undefined, undefined)).toBe(true);
  });
});

describe("parseIsoDate: mês e dia têm de existir", () => {
  it.each(["2026-13-05", "2026-00-10", "2026-02-30"])(
    "%s é recusada",
    (value) => {
      expect(parseIsoDate(value)).toBeUndefined();
    }
  );

  it("2026-12-05 é o dia 5 de dezembro ao meio-dia local", () => {
    const date = parseIsoDate("2026-12-05");
    expect(date).toBeInstanceOf(Date);
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(11);
    expect(date?.getDate()).toBe(5);
    expect(date?.getHours()).toBe(12);
  });
});
