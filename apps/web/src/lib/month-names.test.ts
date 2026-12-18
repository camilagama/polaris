import { describe, expect, it } from "vitest";
import {
  MONTH_ABBREVIATIONS,
  MONTH_NAMES,
  monthAbbreviation,
  monthName,
} from "./month-names";

const NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const ABBREVIATIONS = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

describe("month names", () => {
  it("lists the twelve names and abbreviations in order", () => {
    expect([...MONTH_NAMES]).toEqual(NAMES);
    expect([...MONTH_ABBREVIATIONS]).toEqual(ABBREVIATIONS);
  });

  it.each(NAMES.map((name, index) => [index + 1, name] as const))(
    "names month %i as %s from a month or a day",
    (month, name) => {
      const mm = String(month).padStart(2, "0");
      expect(monthName(`2026-${mm}`)).toBe(name);
      expect(monthName(`2026-${mm}-15`)).toBe(name);
    }
  );

  it.each(ABBREVIATIONS.map((label, index) => [index + 1, label] as const))(
    "abbreviates month %i as %s from a month or a day",
    (month, label) => {
      const mm = String(month).padStart(2, "0");
      expect(monthAbbreviation(`2026-${mm}`)).toBe(label);
      expect(monthAbbreviation(`2026-${mm}-15`)).toBe(label);
    }
  );

  it("gives back the input when the month does not exist", () => {
    expect(monthName("2026-13-01")).toBe("2026-13-01");
    expect(monthName("2026-00")).toBe("2026-00");
    expect(monthAbbreviation("2026-13")).toBe("2026-13");
    expect(monthAbbreviation("2026-13-01")).toBe("2026-13-01");
  });
});
