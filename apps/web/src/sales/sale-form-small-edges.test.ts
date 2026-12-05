import { afterEach, describe, expect, it } from "vitest";
import {
  isDefiniteRejection,
  localDay,
  quantityUnits,
  rejectSubmission,
} from "./sale-form-model";

describe("isDefiniteRejection", () => {
  it.each([
    "UNAUTHORIZED",
    "FORBIDDEN",
    "BAD_REQUEST",
    "NOT_FOUND",
    "CONFLICT",
  ])("is true when the server answered %s", (code) => {
    expect(isDefiniteRejection({ code })).toBe(true);
  });

  it.each([
    ["a server fault", { code: "INTERNAL_SERVER_ERROR" }],
    ["a gateway timeout", { code: "GATEWAY_TIMEOUT" }],
    ["a rate limit", { code: "TOO_MANY_REQUESTS" }],
    ["a network failure", new TypeError("Failed to fetch")],
    ["a plain error", new Error("boom")],
    ["null", null],
    ["undefined", undefined],
    ["a text", "CONFLICT"],
    ["a numeric code", { code: 409 }],
  ])("is false for %s, which may have taken effect", (_label, error) => {
    expect(isDefiniteRejection(error)).toBe(false);
  });
});

describe("localDay", () => {
  const originalZone = process.env.TZ;

  afterEach(() => {
    if (originalZone === undefined) {
      Reflect.deleteProperty(process.env, "TZ");
    } else {
      process.env.TZ = originalZone;
    }
  });

  it("reads the day of a device behind UTC, whose evening is already the next day in UTC", () => {
    process.env.TZ = "America/Sao_Paulo";
    const lateEvening = new Date(2026, 9, 5, 23, 30);
    expect(localDay(lateEvening.toISOString())).toBe("2026-10-05");
  });

  it("reads the day of a device ahead of UTC, whose first minutes of the year are still the last day of the old one in UTC", () => {
    process.env.TZ = "Asia/Tokyo";
    const newYear = new Date(2026, 0, 1, 0, 5);
    expect(localDay(newYear.toISOString())).toBe("2026-01-01");
  });

  it("pads a one digit month and day", () => {
    expect(localDay(new Date(2026, 2, 7, 12).toISOString())).toBe("2026-03-07");
  });

  it.each(["abc", ""])("is empty for %j, which is not a date", (text) => {
    expect(localDay(text)).toBe("");
  });
});

describe("quantityUnits", () => {
  it.each([
    ["3", 3],
    [" 12 ", 12],
    ["2147483647", 2_147_483_647],
  ])("counts %j as %d", (text, units) => {
    expect(quantityUnits(text)).toBe(units);
  });

  it.each([
    ["empty", ""],
    ["zero", "0"],
    ["negative", "-1"],
    ["a dot decimal", "1.5"],
    ["a comma decimal", "1,5"],
    ["letters", "abc"],
    ["above the maximum", "2147483648"],
    ["eleven digits", "12345678901"],
  ])("counts zero for %s", (_label, text) => {
    expect(quantityUnits(text)).toBe(0);
  });
});

describe("rejectSubmission", () => {
  it("fails before any request, with nothing to discard and nothing that may have happened", () => {
    expect(rejectSubmission("Revise os itens.")).toStrictEqual({
      failure: {
        discardAttempt: false,
        entry: null,
        kind: "bad_request",
        message: "Revise os itens.",
        reason: null,
        refreshData: false,
        unknownOutcome: false,
      },
      phase: "failed",
    });
  });
});
