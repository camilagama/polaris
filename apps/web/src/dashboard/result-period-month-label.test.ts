import { describe, expect, it } from "vitest";
import { monthAbbreviation, monthName } from "../lib/month-names";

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
] as const;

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
] as const;

describe("the label of every month on the axis and in the table", () => {
  // The two-digit months (10, 11 and 12) are the ones a cut of the month number can get wrong:
  // "11" read as "1" would label November as January.
  it.each(
    ABBREVIATIONS.map((label, index) => ({
      label,
      month: String(index + 1).padStart(2, "0"),
    }))
  )("abbreviates 2026-$month as $label", ({ label, month }) => {
    expect(monthAbbreviation(`2026-${month}`)).toBe(label);
    expect(monthAbbreviation(`2026-${month}-15`)).toBe(label);
  });

  it.each(
    NAMES.map((name, index) => ({
      month: String(index + 1).padStart(2, "0"),
      name,
    }))
  )("names 2026-$month as $name", ({ month, name }) => {
    expect(monthName(`2026-${month}`)).toBe(name);
    expect(monthName(`2026-${month}-15`)).toBe(name);
  });
});
