import { describe, expect, it } from "vitest";
import { mergeProjectionXDomainMax } from "./projection-config";

describe("the end of the date axis", () => {
  // the chart of the screens asks too, and it has no projection line
  it("stays on the last day of the data when there is no projection", () => {
    const lastDay = Date.UTC(2026, 9, 25);
    expect(mergeProjectionXDomainMax(lastDay, [])).toBe(lastDay);
  });
});
