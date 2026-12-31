import { describe, expect, it } from "vitest";
import {
  indicatorFadeGradientStops,
  resolveVerticalFadeSides,
} from "./indicator-fade";

describe("the line of the day read, faded at both ends by a tenth", () => {
  it("is clear at its two ends and solid between the first and the last tenth of its height", () => {
    expect(
      indicatorFadeGradientStops(resolveVerticalFadeSides("both"), 10)
    ).toEqual([
      { offset: "0%", opacity: 0 },
      { offset: "10%", opacity: 1 },
      { offset: "50%", opacity: 1 },
      { offset: "90%", opacity: 1 },
      { offset: "100%", opacity: 0 },
    ]);
  });
});
