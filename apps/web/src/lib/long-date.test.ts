import { localDate } from "@polaris/domain/organization/closure-deadlines";
import { describe, expect, it } from "vitest";
import { formatLongDate } from "./long-date";

describe("formatLongDate", () => {
  it("writes a calendar date in Portuguese", () => {
    expect(formatLongDate("2027-01-18")).toBe("18 de janeiro de 2027");
  });

  it("writes the first of the month as the ordinal, and no other day", () => {
    expect(formatLongDate("2027-02-01")).toBe("1º de fevereiro de 2027");
    expect(formatLongDate("2027-02-10")).toBe("10 de fevereiro de 2027");
    expect(formatLongDate("2027-02-11")).toBe("11 de fevereiro de 2027");
  });

  it("keeps the day of a local date taken from an instant in a zone behind UTC", () => {
    const zone = "America/Sao_Paulo";
    const morning = localDate(new Date("2027-02-01T10:00:00.000Z"), zone);
    const lateNight = localDate(new Date("2027-02-01T02:00:00.000Z"), zone);
    expect(formatLongDate(morning)).toBe("1º de fevereiro de 2027");
    expect(formatLongDate(lateNight)).toBe("31 de janeiro de 2027");
  });
});
