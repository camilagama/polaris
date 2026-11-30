import { describe, expect, it } from "vitest";
import { priorDaysRead } from "./result-kpis";

const OCTOBER = { from: "2026-10-01", to: "2026-10-31" };
const THIRTY = { from: "2026-10-02", to: "2026-10-31" };

describe("priorDaysRead", () => {
  it("counts the days from the first one to the day read", () => {
    expect(priorDaysRead(OCTOBER, 0)).toBe(1);
    expect(priorDaysRead(OCTOBER, 24)).toBe(25);
  });

  it("stops at the last day of the period before", () => {
    expect(priorDaysRead(OCTOBER, 29)).toBe(30);
    expect(priorDaysRead(OCTOBER, 30)).toBe(31);
    expect(priorDaysRead(OCTOBER, 45)).toBe(31);
    expect(priorDaysRead(THIRTY, 45)).toBe(30);
  });
});
