import { describe, expect, it } from "vitest";
import {
  missingDaysText,
  missingInformed,
  missingInputOf,
  missingShort,
  monthLabel,
  singleUnknownMonth,
} from "./missing-input";

describe("missingInputOf", () => {
  it("is fee when only the processing fee is unknown and no item line lacks cost", () => {
    expect(
      missingInputOf({
        anticipationFeesUnknown: 0,
        itemLinesWithUnknownCost: 0,
        processingFeesUnknown: 2,
      })
    ).toBe("fee");
  });

  it("is fee when only the anticipation fee is unknown and no item line lacks cost", () => {
    expect(
      missingInputOf({
        anticipationFeesUnknown: 1,
        itemLinesWithUnknownCost: 0,
        processingFeesUnknown: 0,
      })
    ).toBe("fee");
  });

  it("is fee when both fees are unknown and no item line lacks cost", () => {
    expect(
      missingInputOf({
        anticipationFeesUnknown: 3,
        itemLinesWithUnknownCost: 0,
        processingFeesUnknown: 4,
      })
    ).toBe("fee");
  });

  it("is cost when nothing is unknown, because no count explains the day", () => {
    expect(
      missingInputOf({
        anticipationFeesUnknown: 0,
        itemLinesWithUnknownCost: 0,
        processingFeesUnknown: 0,
      })
    ).toBe("cost");
  });

  it("is cost when exactly one item line lacks cost and a processing fee is unknown", () => {
    expect(
      missingInputOf({
        anticipationFeesUnknown: 0,
        itemLinesWithUnknownCost: 1,
        processingFeesUnknown: 5,
      })
    ).toBe("cost");
  });

  it("is cost when one item line lacks cost and no fee is unknown", () => {
    expect(
      missingInputOf({
        anticipationFeesUnknown: 0,
        itemLinesWithUnknownCost: 1,
        processingFeesUnknown: 0,
      })
    ).toBe("cost");
  });
});

describe("the words of an unknown day", () => {
  it("says what the table and the tooltip call a day without cost or fee", () => {
    expect(missingInformed("cost")).toBe("sem custo informado");
    expect(missingInformed("fee")).toBe("sem taxa informada");
  });

  it("says what a short line calls a day without cost or fee", () => {
    expect(missingShort("cost")).toBe("sem custo");
    expect(missingShort("fee")).toBe("sem taxa");
  });
});

describe("missingDaysText with a month", () => {
  const november = {
    input: "cost",
    month: "novembro",
    total: 25,
    unknown: 3,
  } as const;

  it("names the month before the count", () => {
    expect(missingDaysText(november, "informed")).toBe(
      "novembro: 3 de 25 dias sem custo informado"
    );
  });

  it("capitalises the month when the count opens a sentence", () => {
    expect(missingDaysText(november, "informed", true)).toBe(
      "Novembro: 3 de 25 dias sem custo informado"
    );
  });

  it("keeps the year of a month of another year when it opens a sentence", () => {
    expect(
      missingDaysText(
        { ...november, input: "fee", month: "novembro de 2025" },
        "short",
        true
      )
    ).toBe("Novembro de 2025: 3 de 25 dias sem taxa");
  });

  it("adds nothing when there is no month, even if it opens a sentence", () => {
    expect(
      missingDaysText({ ...november, month: null }, "informed", true)
    ).toBe("3 de 25 dias sem custo informado");
  });

  it("writes day in the singular for a month of one day", () => {
    expect(
      missingDaysText({ ...november, total: 1, unknown: 1 }, "short")
    ).toBe("novembro: 1 de 1 dia sem custo");
  });
});

describe("monthLabel", () => {
  it("is the bare name for a month of this year", () => {
    expect(monthLabel("2026-11-01", "2026")).toBe("novembro");
  });

  it("carries the year for a month of another year", () => {
    expect(monthLabel("2025-11-01", "2026")).toBe("novembro de 2025");
  });

  it("reads a month written without the day", () => {
    expect(monthLabel("2026-01", "2026")).toBe("janeiro");
    expect(monthLabel("2025-01", "2026")).toBe("janeiro de 2025");
  });
});

describe("singleUnknownMonth", () => {
  const october = { date: "2026-10-01", days: 31, unknownDays: 0 };
  const december = { date: "2026-12-01", days: 4 };

  it("returns the one month with unknown days and its own count", () => {
    expect(
      singleUnknownMonth(
        [october, { date: "2026-11-01", days: 7, unknownDays: 1 }, december],
        "2026"
      )
    ).toEqual({ month: "novembro", total: 7, unknown: 1 });
  });

  it("carries the year of a month of another year", () => {
    expect(
      singleUnknownMonth(
        [october, { date: "2025-11-01", days: 7, unknownDays: 1 }],
        "2026"
      )
    ).toEqual({ month: "novembro de 2025", total: 7, unknown: 1 });
  });

  it("does not count a month whose unknown days are zero", () => {
    expect(singleUnknownMonth([october], "2026")).toBeNull();
  });

  it("is null for an entry without a day count, even beside a month without unknown days", () => {
    expect(
      singleUnknownMonth(
        [october, { date: "2026-11-05", unknownDays: 1 }],
        "2026"
      )
    ).toBeNull();
  });
});
