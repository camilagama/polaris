import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  addMonthsClamped,
  calendarDaysBetween,
  firstOfMonth,
  isValidCalendarDate,
  lastOfMonth,
} from "./calendar-date";

const MONTH_LENGTHS: Record<string, readonly number[]> = {
  "2024": [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
  "2026": [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
};

const pad = (value: number): string => String(value).padStart(2, "0");

describe("isValidCalendarDate", () => {
  describe.each(Object.entries(MONTH_LENGTHS))("ano %s", (year, lengths) => {
    it.each(lengths.map((length, index) => [index + 1, length] as const))(
      "mês %i: o dia %i é o último válido e o seguinte não",
      (month, length) => {
        expect(
          isValidCalendarDate(`${year}-${pad(month)}-${pad(length)}`)
        ).toBe(true);
        expect(
          isValidCalendarDate(`${year}-${pad(month)}-${pad(length + 1)}`)
        ).toBe(false);
        expect(isValidCalendarDate(`${year}-${pad(month)}-01`)).toBe(true);
      }
    );
  });

  it("fevereiro: 28 e 29 em 2026, 29 e 30 em 2024", () => {
    expect(isValidCalendarDate("2026-02-28")).toBe(true);
    expect(isValidCalendarDate("2026-02-29")).toBe(false);
    expect(isValidCalendarDate("2024-02-29")).toBe(true);
    expect(isValidCalendarDate("2024-02-30")).toBe(false);
  });

  it("século: divisível por 100 só é bissexto se divisível por 400", () => {
    expect(isValidCalendarDate("1900-02-29")).toBe(false);
    expect(isValidCalendarDate("2100-02-29")).toBe(false);
    expect(isValidCalendarDate("2000-02-29")).toBe(true);
    expect(isValidCalendarDate("2400-02-29")).toBe(true);
    expect(isValidCalendarDate("1900-02-28")).toBe(true);
  });

  it("limites do ano, do mês e do dia", () => {
    expect(isValidCalendarDate("0001-01-01")).toBe(true);
    expect(isValidCalendarDate("9999-12-31")).toBe(true);
    expect(isValidCalendarDate("0000-01-01")).toBe(false);
    expect(isValidCalendarDate("2026-00-10")).toBe(false);
    expect(isValidCalendarDate("2026-13-10")).toBe(false);
    expect(isValidCalendarDate("2026-01-00")).toBe(false);
  });

  it.each([
    ["mês sem zero", "2026-1-5"],
    ["dia sem zero", "2026-01-5"],
    ["ano de 2 dígitos", "26-01-05"],
    ["barras", "2026/01/05"],
    ["sem separador", "20260105"],
    ["com hora", "2026-01-05T00:00:00Z"],
    ["espaço antes", " 2026-01-05"],
    ["espaço depois", "2026-01-05 "],
    ["sinal de mais", "+2026-01-05"],
    ["vazio", ""],
    ["dígitos de largura total", "２０２６-01-05"],
  ])("recusa a forma errada: %s", (_label, value) => {
    expect(isValidCalendarDate(value)).toBe(false);
  });
});

describe("addCalendarDays", () => {
  it.each([
    ["2026-02-28", 1, "2026-03-01"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2026-03-01", -1, "2026-02-28"],
    ["2027-01-01", -1, "2026-12-31"],
    ["2026-10-25", 0, "2026-10-25"],
  ])("%s %i dia(s) dá %s", (date, days, expected) => {
    expect(addCalendarDays(date, days)).toBe(expected);
  });
});

describe("calendarDaysBetween", () => {
  it.each([
    ["2026-10-25", "2026-10-25", 0],
    ["2026-10-25", "2026-10-31", 6],
    ["2026-01-01", "2027-01-01", 365],
    ["2026-10-31", "2026-10-25", -6],
  ])("de %s a %s são %i dias", (from, to, expected) => {
    expect(calendarDaysBetween(from, to)).toBe(expected);
  });
});

describe("firstOfMonth", () => {
  it.each([
    ["2026-12-31", "2026-12-01"],
    ["2026-02-01", "2026-02-01"],
    ["2024-02-29", "2024-02-01"],
  ])("%s abre em %s", (date, expected) => {
    expect(firstOfMonth(date)).toBe(expected);
  });
});

describe("lastOfMonth", () => {
  it.each([
    ["2024-02-10", "2024-02-29"],
    ["2026-02-01", "2026-02-28"],
    ["2026-12-31", "2026-12-31"],
    ["2026-04-15", "2026-04-30"],
    ["2026-10-01", "2026-10-31"],
  ])("%s fecha em %s", (date, expected) => {
    expect(lastOfMonth(date)).toBe(expected);
  });
});

describe("anos abaixo de 100", () => {
  it("lê o ano literal em vez de 1900 mais o ano", () => {
    expect(addCalendarDays("0000-01-01", 0)).toBe("0000-01-01");
    expect(calendarDaysBetween("0000-01-01", "0001-01-01")).toBe(366);
    expect(addCalendarDays("0099-12-31", 1)).toBe("0100-01-01");
  });
});

describe("addMonthsClamped", () => {
  it.each([
    ["2026-01-31", 1, "2026-02-28"],
    ["2028-01-31", 1, "2028-02-29"],
    ["2026-08-31", 6, "2027-02-28"],
    ["2026-11-15", 14, "2028-01-15"],
    ["2026-11-15", 0, "2026-11-15"],
    ["2026-12-31", 12, "2027-12-31"],
  ])("%s + %i meses = %s", (date, months, expected) => {
    expect(addMonthsClamped(date, months)).toBe(expected);
  });
});
